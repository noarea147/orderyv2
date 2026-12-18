/**
 * Optional AI helpers (spec §6.1 step 5 and §6.2): menu photo import and auto-translation, with
 * the official Anthropic SDK. Both are off unless `ANTHROPIC_API_KEY` is set (`aiEnabled()`), and
 * the dashboard hides the buttons through `GET /biz/ai/status`.
 */
import Anthropic from '@anthropic-ai/sdk';
import { ITEM_TAGS, importedMenuSchema, type ImportedMenu, type Locale } from '@ordery/shared';
import { z } from 'zod';
import { ApiError } from '../errors';
import { env } from '../env';
import { log } from '../logger';

export const DEFAULT_AI_MODEL = 'claude-opus-5-5';

export function aiEnabled(): boolean {
  return env.anthropicApiKey !== '';
}

export function aiModel(): string {
  return process.env.ANTHROPIC_MODEL?.trim() || DEFAULT_AI_MODEL;
}

let client: Anthropic | null = null;
function getClient(): Anthropic {
  if (!aiEnabled())
    throw new ApiError('BAD_REQUEST', 'AI features are not configured', {
      details: { reason: 'ai_disabled' },
    });
  client ??= new Anthropic({ apiKey: env.anthropicApiKey, maxRetries: 2, timeout: 180_000 });
  return client;
}

/** Test hook: replace the SDK client (null restores the default). */
export function setAnthropicClient(value: Anthropic | null): void {
  client = value;
}

/**
 * One structured-output request (`output_config.format` = JSON schema), with server-side refusal
 * fallbacks on. Returns the parsed JSON text of the reply.
 */
async function structuredRequest(
  content: Anthropic.Beta.BetaContentBlockParam[],
  system: string,
  schema: Record<string, unknown>,
  maxTokens: number,
): Promise<unknown> {
  const anthropic = getClient();
  let message: Anthropic.Beta.BetaMessage;
  try {
    message = await anthropic.beta.messages
      .stream({
        model: aiModel(),
        max_tokens: maxTokens,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system,
        output_config: { effort: 'medium', format: { type: 'json_schema', schema } },
        messages: [{ role: 'user', content }],
      })
      .finalMessage();
  } catch (error) {
    if (error instanceof Anthropic.RateLimitError) {
      throw new ApiError('RATE_LIMITED', 'The AI service is busy, try again in a minute');
    }
    if (error instanceof Anthropic.BadRequestError) {
      log().warn({ err: error }, 'AI request rejected');
      throw new ApiError('BAD_REQUEST', 'The AI service could not read this input', {
        details: { reason: 'ai_rejected' },
      });
    }
    if (error instanceof Anthropic.APIError) {
      log().error({ err: error, status: error.status }, 'AI request failed');
      throw new ApiError('INTERNAL_ERROR', 'The AI service failed', { status: 502 });
    }
    throw error;
  }
  if (message.stop_reason === 'refusal') {
    throw new ApiError('BAD_REQUEST', 'The AI service declined this input', {
      details: { reason: 'ai_refused' },
    });
  }
  if (message.stop_reason === 'max_tokens') {
    throw new ApiError(
      'BAD_REQUEST',
      'The menu is too long to read in one photo: import it in several photos',
      {
        details: { reason: 'ai_output_truncated' },
      },
    );
  }
  const text =
    message.content.find((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')?.text ?? '';
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError('INTERNAL_ERROR', 'The AI reply could not be read', { status: 502 });
  }
}

// ── Menu photo import ────────────────────────────────────────────────────────

const translationsJsonSchema = {
  type: 'object',
  properties: { fr: { type: 'string' }, ar: { type: 'string' }, en: { type: 'string' } },
  required: ['fr', 'ar', 'en'],
  additionalProperties: false,
} as const;

const PHOTO_MENU_SCHEMA = {
  type: 'object',
  properties: {
    sections: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: translationsJsonSchema,
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: translationsJsonSchema,
                description: translationsJsonSchema,
                priceMillimes: { type: 'integer' },
                tags: { type: 'array', items: { type: 'string', enum: [...ITEM_TAGS] } },
                variants: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: { name: { type: 'string' }, priceMillimes: { type: 'integer' } },
                    required: ['name', 'priceMillimes'],
                    additionalProperties: false,
                  },
                },
              },
              required: ['name', 'description', 'priceMillimes', 'tags', 'variants'],
              additionalProperties: false,
            },
          },
        },
        required: ['name', 'items'],
        additionalProperties: false,
      },
    },
  },
  required: ['sections'],
  additionalProperties: false,
} as const;

const PHOTO_SYSTEM = `You read photos of café and restaurant menus in Tunisia and return their content as structured data for the owner to review before saving.
Rules:
- Keep the menu's own sections and order. Copy names as written (French, Arabic or Tunisian Derja), fixing only obvious OCR-style typos.
- Fill every language: "fr" (French, required), "ar" (Modern Standard Arabic) and "en" (English). Translate when the menu shows only one language; keep well-known dish names (ojja, lablabi, kafteji, brik, makloub, chapati, bambalouni, capucin, direct) in their usual spelling. Use "" for a description the menu does not have.
- Prices are Tunisian dinars with 3 decimals. Return integer millimes: "4,500" or "4.5" or "4D500" = 4500; "12" = 12000; "800" written for a coffee usually means 800 millimes. Use 0 only when no price is readable.
- When an item has several sizes or fillings with different prices (Petit/Grand, Thon/Escalope), list them as variants and set priceMillimes to the cheapest one.
- tags: only "vegetarian", "spicy", "new", "popular" or "homemade" when the menu says so (icons or words).
- Ignore text that is not part of the menu (addresses, Wi-Fi codes, social handles).`;

const SUPPORTED_MEDIA = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const;
type SupportedMedia = (typeof SUPPORTED_MEDIA)[number];

function blankToNull(value: string): string | null {
  const v = value.trim();
  return v === '' ? null : v;
}

const aiItemSchema = z.object({
  name: z.object({ fr: z.string(), ar: z.string(), en: z.string() }),
  description: z.object({ fr: z.string(), ar: z.string(), en: z.string() }),
  priceMillimes: z.number().int(),
  tags: z.array(z.string()),
  variants: z.array(z.object({ name: z.string(), priceMillimes: z.number().int() })),
});
const aiMenuSchema = z.object({
  sections: z.array(
    z.object({
      name: z.object({ fr: z.string(), ar: z.string(), en: z.string() }),
      items: z.array(aiItemSchema),
    }),
  ),
});

/** Converts the model's raw JSON into the shared `ImportedMenu` (validated with zod). */
export function normalizeAiMenu(raw: unknown): ImportedMenu {
  const parsed = aiMenuSchema.safeParse(raw);
  if (!parsed.success)
    throw new ApiError('INTERNAL_ERROR', 'The AI reply had an unexpected shape', { status: 502 });
  const candidate = {
    sections: parsed.data.sections
      .map((s) => ({
        name: {
          fr: s.name.fr.trim() || s.name.en.trim() || s.name.ar.trim() || 'Menu',
          ar: blankToNull(s.name.ar),
          en: blankToNull(s.name.en),
        },
        items: s.items
          .filter((i) => (i.name.fr || i.name.ar || i.name.en).trim() !== '')
          .map((i) => {
            const desc = {
              fr: blankToNull(i.description.fr),
              ar: blankToNull(i.description.ar),
              en: blankToNull(i.description.en),
            };
            const variants = i.variants
              .filter((v) => v.name.trim() !== '' && v.priceMillimes >= 0)
              .map((v) => ({ name: v.name.trim().slice(0, 60), priceMillimes: v.priceMillimes }));
            const price =
              variants.length > 0
                ? Math.min(...variants.map((v) => v.priceMillimes))
                : Math.max(0, i.priceMillimes);
            return {
              name: {
                fr: (i.name.fr.trim() || i.name.en.trim() || i.name.ar.trim()).slice(0, 120),
                ar: blankToNull(i.name.ar)?.slice(0, 120) ?? null,
                en: blankToNull(i.name.en)?.slice(0, 120) ?? null,
              },
              description: desc.fr || desc.ar || desc.en ? desc : null,
              priceMillimes: price,
              tags: [
                ...new Set(
                  i.tags.filter((t): t is (typeof ITEM_TAGS)[number] =>
                    (ITEM_TAGS as readonly string[]).includes(t),
                  ),
                ),
              ],
              variants: variants.slice(0, 10),
            };
          }),
      }))
      .filter((s) => s.items.length > 0),
  };
  const result = importedMenuSchema.safeParse(candidate);
  if (!result.success) {
    throw new ApiError('BAD_REQUEST', 'No menu items could be read from this photo', {
      details: { reason: 'nothing_found' },
    });
  }
  return result.data;
}

/** Reads a menu photo and returns sections, items and prices for the owner to review. */
export async function importMenuFromPhoto(bytes: Buffer, mediaType: string): Promise<ImportedMenu> {
  let data = bytes;
  let media = mediaType as SupportedMedia;
  if (!(SUPPORTED_MEDIA as readonly string[]).includes(mediaType) || bytes.length > 4_500_000) {
    // HEIC or very large photos: normalize to a JPEG the API accepts.
    const { default: sharp } = await import('sharp');
    data = await sharp(bytes)
      .rotate()
      .resize(2400, 2400, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 85 })
      .toBuffer();
    media = 'image/jpeg';
  }
  const raw = await structuredRequest(
    [
      {
        type: 'image',
        source: { type: 'base64', media_type: media, data: data.toString('base64') },
      },
      { type: 'text', text: 'Extract this menu.' },
    ],
    PHOTO_SYSTEM,
    PHOTO_MENU_SCHEMA,
    32_000,
  );
  return normalizeAiMenu(raw);
}

// ── Auto-translate ───────────────────────────────────────────────────────────

const LANGUAGE_NAMES: Record<Locale, string> = {
  fr: 'French',
  ar: 'Modern Standard Arabic',
  en: 'English',
};

/** Translates menu texts (names, descriptions) from one language into the others. */
export async function translateTexts(
  texts: readonly string[],
  from: Locale,
  to: readonly Locale[],
): Promise<{ source: string; translations: Partial<Record<Locale, string>> }[]> {
  const targets = [...new Set(to.filter((l) => l !== from))];
  if (targets.length === 0) return texts.map((source) => ({ source, translations: {} }));
  const schema = {
    type: 'object',
    properties: {
      translations: {
        type: 'array',
        items: {
          type: 'object',
          properties: Object.fromEntries(targets.map((l) => [l, { type: 'string' }])),
          required: targets,
          additionalProperties: false,
        },
      },
    },
    required: ['translations'],
    additionalProperties: false,
  };
  const system = `You translate café and restaurant menu texts for a Tunisian app. Translate from ${LANGUAGE_NAMES[from]} into ${targets
    .map((l) => LANGUAGE_NAMES[l])
    .join(
      ' and ',
    )}. Keep it short and natural, as on a printed menu. Keep Tunisian dish names in their usual spelling (ojja, lablabi, kafteji, brik, makloub, chapati, bambalouni, capucin, direct) and transliterate them in Arabic (عجة، لبلابي، كفتاجي، بريك، مقلوب، شباتي، بمبالوني). Never add prices or commentary. Return exactly one entry per input text, in the same order.`;
  const raw = await structuredRequest(
    [{ type: 'text', text: JSON.stringify(texts.map((text, index) => ({ index, text }))) }],
    system,
    schema,
    16_000,
  );
  const parsed = z.object({ translations: z.array(z.record(z.string())) }).safeParse(raw);
  if (!parsed.success || parsed.data.translations.length !== texts.length) {
    throw new ApiError('INTERNAL_ERROR', 'The AI reply had an unexpected shape', { status: 502 });
  }
  return texts.map((source, i) => {
    const row = parsed.data.translations[i] ?? {};
    const translations: Partial<Record<Locale, string>> = {};
    for (const l of targets) {
      const value = row[l]?.trim();
      if (value) translations[l] = value.slice(0, 2000);
    }
    return { source, translations };
  });
}
