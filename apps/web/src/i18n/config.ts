/** Locale plumbing shared by the middleware (edge), the next-intl request config and components. */
import { LOCALES, type Locale } from '@tawla/shared/i18n';

/** Cookie that remembers the visitor's language (1 year). */
export const LOCALE_COOKIE = 'tawla_locale';
/** Request header set by the middleware on `/<locale>/…` SEO pages: the path wins over the cookie. */
export const LOCALE_HEADER = 'x-tawla-locale';
/** Request header set by the middleware with the current pathname (for `?next=` on redirects). */
export const PATHNAME_HEADER = 'x-tawla-pathname';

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
