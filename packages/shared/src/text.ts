/** Text helpers shared by search, slugs and the profanity filter. */

const COMBINING_MARKS = /[̀-ͯ]/g;
/** Arabic diacritics (tashkeel), Quranic marks and tatweel. */
const ARABIC_MARKS = /[ؐ-ًؚ-ٰٟۖ-ۭـ]/g;

/** Lowercases, strips Latin accents and Arabic diacritics, unifies common Arabic letter variants. */
export function normalizeText(input: string): string {
  return input
    .normalize('NFD')
    .replace(COMBINING_MARKS, '')
    .replace(ARABIC_MARKS, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/œ/gi, 'oe')
    .replace(/æ/gi, 'ae')
    .toLowerCase()
    .trim();
}

/** Splits normalized text into word tokens (Latin letters, digits, Arabic letters). */
export function tokenize(input: string): string[] {
  return normalizeText(input)
    .split(/[^a-z0-9ء-ي]+/)
    .filter((t) => t.length > 0);
}

/** URL slug: `"Café des Délices — La Marsa"` → `"cafe-des-delices-la-marsa"`. Non-Latin text is dropped. */
export function slugify(input: string, maxLength = 60): string {
  const slug = normalizeText(input)
    .replace(/[’'`]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug.slice(0, maxLength).replace(/-+$/g, '');
}

/** Appends a numeric suffix until `exists` returns false: `cafe-x`, `cafe-x-2`, `cafe-x-3`… */
export async function uniqueSlug(
  base: string,
  exists: (candidate: string) => boolean | Promise<boolean>,
  fallback = 'venue',
): Promise<string> {
  const root = slugify(base) || fallback;
  let candidate = root;
  let i = 2;
  while (await exists(candidate)) {
    candidate = `${root}-${i}`;
    i += 1;
  }
  return candidate;
}

export function truncate(input: string, max: number): string {
  if (input.length <= max) return input;
  return input.slice(0, Math.max(0, max - 1)).trimEnd() + '…';
}
