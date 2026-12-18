import { TIME_ZONE, formatTND, type Locale } from '@ordery/shared';

export const money = (millimes: number, locale: Locale): string => formatTND(millimes, locale);

export function dateLabel(iso: string | null | undefined, locale: Locale, withTime = false): string {
  if (!iso) return '';
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-TN' : locale, {
    dateStyle: 'medium',
    ...(withTime ? { timeStyle: 'short' } : {}),
    timeZone: TIME_ZONE,
  }).format(new Date(iso));
}

/** Short human reference of an order id. */
export const orderRef = (id: string): string => id.replace(/[^a-z0-9]/gi, '').slice(-6).toUpperCase();
