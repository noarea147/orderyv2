/**
 * Display helpers of the public web, usable from server and client components (no hooks).
 * `t` is a root next-intl translator (`useTranslations()` / `getTranslations()`).
 */
import {
  AMENITY_LABELS,
  NEIGHBORHOODS,
  VENUE_TYPE_LABELS,
  labelOf,
  type Amenity,
  type Locale,
  type VenueCard,
  type VenueType,
} from '@ordery/shared';

export type Translate = (key: string, params?: Record<string, string | number>) => string;

/** "Ouvert · ferme à 01:00", "Fermé · ouvre demain à 07:00"… */
export function statusLine(t: Translate, venue: Pick<VenueCard, 'statusLabel' | 'openStatus'>): string {
  const label = venue.statusLabel;
  if (!label) return t(venue.openStatus.isOpen ? 'venue.status.open' : 'venue.status.closed');
  const params: Record<string, string | number> = {};
  if (label.params.time) params.time = label.params.time;
  if (label.params.weekday !== undefined) params.day = t(`weekdays.long.${label.params.weekday}`);
  return t(label.key, params);
}

export function typeLabel(type: VenueType, locale: Locale): string {
  return labelOf(VENUE_TYPE_LABELS[type], locale);
}

export function typeLabels(types: readonly VenueType[], locale: Locale, max = 3): string {
  return types
    .slice(0, max)
    .map((type) => typeLabel(type, locale))
    .join(' · ');
}

export function amenityLabel(amenity: Amenity, locale: Locale): string {
  return labelOf(AMENITY_LABELS[amenity], locale);
}

/** Rating with one decimal in the locale's convention ("4,6" in French). */
export function formatRating(value: number, locale: Locale): string {
  const fixed = (Math.round(value * 10) / 10).toFixed(1);
  return locale === 'en' ? fixed : fixed.replace('.', ',');
}

/** `+216 XX XXX XXX` → `21612345678` for wa.me links. */
export function whatsappNumber(phone: string): string {
  return phone.replace(/\D/g, '');
}

/** Absolute social URL from a handle or URL. */
export function socialUrl(kind: 'instagram' | 'facebook', value: string): string {
  if (/^https?:\/\//i.test(value)) return value;
  const handle = value.replace(/^@/, '').trim();
  return kind === 'instagram' ? `https://instagram.com/${handle}` : `https://facebook.com/${handle}`;
}

/** Long date in Africa/Tunis ("samedi 13 décembre"). */
export function formatDay(iso: string | Date, locale: Locale, withYear = false): string {
  const date = typeof iso === 'string' ? new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso) : iso;
  return new Intl.DateTimeFormat(intlLocale(locale), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    ...(withYear ? { year: 'numeric' } : {}),
    timeZone: 'Africa/Tunis',
  }).format(date);
}

export function formatTime(iso: string | Date, locale: Locale): string {
  const date = typeof iso === 'string' ? new Date(iso) : iso;
  return new Intl.DateTimeFormat(intlLocale(locale), {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'Africa/Tunis',
  }).format(date);
}

/** Intl locale with Latin digits (prices and times stay readable in Arabic, as on Tunisian menus). */
export function intlLocale(locale: Locale): string {
  return locale === 'ar' ? 'ar-TN-u-nu-latn' : locale === 'en' ? 'en-GB' : 'fr-TN';
}

/** Neighborhood display name in the locale (Arabic name of the shared suggestion when known). */
export function areaLabelOf(governorate: string, name: string, locale: Locale): string {
  if (locale !== 'ar') return name;
  const needle = name.trim().toLowerCase();
  const known = NEIGHBORHOODS.find((h) => h.governorate === governorate && h.name.toLowerCase() === needle);
  return known?.nameAr || name;
}
