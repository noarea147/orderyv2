/** Locale plumbing shared by the middleware (edge), the next-intl request config and components. */
import { LOCALES, type Locale } from '@ordery/shared/i18n';

/** Cookie that remembers the visitor's language (1 year). */
export const LOCALE_COOKIE = 'ordery_locale';
/** Request header set by the middleware on `/<locale>/…` SEO pages: the path wins over the cookie. */
export const LOCALE_HEADER = 'x-ordery-locale';
/** Request header set by the middleware with the current pathname (for `?next=` on redirects). */
export const PATHNAME_HEADER = 'x-ordery-pathname';

/** Request header set by the middleware when a QR menu request is a new scan (see `QR_SCAN_COOKIE`). */
export const QR_SCAN_HEADER = 'x-ordery-qr-scan';
/** Per-token cookie (path `/q/<token>`) of a visit already counted as a scan. */
export const QR_SCAN_COOKIE = 'ordery_scan';
/** Refreshes, language switches and returns to the menu within this time belong to the same scan. */
export const QR_SCAN_WINDOW_SECONDS = 30 * 60;

const PATH_LOCALE = new RegExp(`^/(${LOCALES.join('|')})(?=/|$)`);

/** `/ar/cafe/tunis/la-marsa` → `ar`; null for paths without a locale prefix. */
export function localeFromPath(pathname: string): Locale | null {
  const match = PATH_LOCALE.exec(pathname);
  return match ? (match[1] as Locale) : null;
}

/** Same page in another language, for locale-prefixed paths (others keep their URL). */
export function switchPathLocale(pathname: string, locale: Locale): string {
  return localeFromPath(pathname) ? pathname.replace(PATH_LOCALE, `/${locale}`) : pathname;
}
