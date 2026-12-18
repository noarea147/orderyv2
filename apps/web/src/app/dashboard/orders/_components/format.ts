import { formatTND, type Locale } from '@ordery/shared';

export function formatMoney(millimes: number, locale: Locale): string {
  return formatTND(millimes, locale);
}
