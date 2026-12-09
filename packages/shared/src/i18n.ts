/**
 * i18n: locales, message catalogs and tiny helpers.
 * The JSON catalogs use single-brace placeholders (`{name}`), which next-intl reads natively;
 * on mobile configure i18next with `interpolation: { prefix: '{', suffix: '}' }`.
 */
import ar from '../i18n/ar.json';
import en from '../i18n/en.json';
import fr from '../i18n/fr.json';

export const LOCALES = ['fr', 'ar', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'fr';
export const RTL_LOCALES: readonly Locale[] = ['ar'];

/** Shape of a message catalog (French is the reference). */
export type Messages = typeof fr;

export const messages: Record<Locale, Messages> = { fr, ar, en };

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

/** Normalizes anything (`"ar-TN"`, `"EN"`, undefined) to a supported locale, defaulting to French. */
export function toLocale(value: string | null | undefined): Locale {
  if (!value) return DEFAULT_LOCALE;
  const base = value.toLowerCase().split(/[-_]/)[0] ?? '';
  return isLocale(base) ? base : DEFAULT_LOCALE;
}

export function isRtl(locale: string | null | undefined): boolean {
  return (RTL_LOCALES as readonly string[]).includes(toLocale(locale));
}

export function dirOf(locale: string | null | undefined): 'rtl' | 'ltr' {
  return isRtl(locale) ? 'rtl' : 'ltr';
}

export function getMessages(locale: string | null | undefined): Messages {
  return messages[toLocale(locale)];
}

/** Best locale for an `Accept-Language` header. */
export function localeFromAcceptLanguage(header: string | null | undefined): Locale {
  if (!header) return DEFAULT_LOCALE;
  const ranked = header
    .split(',')
    .map((part) => {
      const [tag, ...params] = part.trim().split(';');
      const q = params.map((p) => /^q=([\d.]+)$/.exec(p.trim())?.[1]).find((v) => v !== undefined);
      return { tag: (tag ?? '').toLowerCase(), q: q === undefined ? 1 : Number.parseFloat(q) };
    })
    .filter((x) => x.tag && Number.isFinite(x.q))
    .sort((a, b) => b.q - a.q);
  for (const { tag } of ranked) {
    const base = tag.split('-')[0] ?? '';
    if (isLocale(base)) return base;
  }
  return DEFAULT_LOCALE;
}

type Join<K extends string, P extends string> = `${K}.${P}`;
/** Dot-separated paths of every leaf string in a catalog, e.g. `"venue.status.openUntil"`. */
export type MessageKey<T = Messages> = {
  [K in keyof T & string]: T[K] extends string
    ? K
    : T[K] extends object
      ? Join<K, MessageKey<T[K]>>
      : never;
}[keyof T & string];

export type MessageParams = Record<string, string | number>;

function lookup(catalog: unknown, key: string): string | undefined {
  let node: unknown = catalog;
  for (const part of key.split('.')) {
    if (typeof node !== 'object' || node === null) return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === 'string' ? node : undefined;
}

/** Replaces `{name}` placeholders. Unknown placeholders are left untouched. */
export function interpolate(template: string, params?: MessageParams): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

/**
 * Framework-free translation (server code, emails, push notifications, PDFs).
 * Falls back to French, then to the key itself.
 */
export function translate(
  locale: string | null | undefined,
  key: MessageKey | string,
  params?: MessageParams,
): string {
  const template = lookup(getMessages(locale), key) ?? lookup(messages[DEFAULT_LOCALE], key) ?? key;
  return interpolate(template, params);
}

/** A translator bound to one locale. */
export function createTranslator(
  locale: string | null | undefined,
): (key: MessageKey | string, params?: MessageParams) => string {
  return (key, params) => translate(locale, key, params);
}

/** Translated content stored in the DB (venue description, item names…). French is the base language. */
export interface Translations {
  fr?: string | null;
  ar?: string | null;
  en?: string | null;
}

/**
 * Picks the text for a locale from a translations object (or JSON column of unknown shape),
 * falling back to French, then to any non-empty value.
 */
export function pickTranslation(value: unknown, locale: string | null | undefined): string {
  if (typeof value === 'string') return value;
  if (typeof value !== 'object' || value === null) return '';
  const rec = value as Record<string, unknown>;
  const order: string[] = [toLocale(locale), 'fr', 'en', 'ar'];
  for (const key of order) {
    const v = rec[key];
    if (typeof v === 'string' && v.trim().length > 0) return v;
  }
  return '';
}

/** Every flattened key of a catalog — used by the parity test and tooling. */
export function flattenKeys(catalog: unknown, prefix = ''): string[] {
  if (typeof catalog !== 'object' || catalog === null) return [];
  const out: string[] = [];
  for (const [key, value] of Object.entries(catalog as Record<string, unknown>)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') out.push(path);
    else out.push(...flattenKeys(value, path));
  }
  return out;
}

/** Locales to emit as `hreflang` alternates. */
export const HREFLANG: Record<Locale, string> = { fr: 'fr-TN', ar: 'ar-TN', en: 'en' };
