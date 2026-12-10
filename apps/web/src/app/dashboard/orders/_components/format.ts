import { formatTND, type Locale } from '@tawla/shared';

export function formatMoney(millimes: number, locale: Locale): string {
  return formatTND(millimes, locale);
}
