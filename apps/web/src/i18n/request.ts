/**
 * next-intl request config (no locale-prefixed routing). The locale of a request is, in order:
 *   1. the `/<locale>/…` path prefix of SEO listing pages (header set by the middleware);
 *   2. the `ordery_locale` cookie (language switcher, sign-in);
 *   3. the browser's `Accept-Language`;
 *   4. French.
 * On the QR menu (`/q/<token>…`) the result is then limited to the languages the venue shows.
 * Messages are the shared catalogs of `@ordery/shared/i18n/{fr,ar,en}.json`.
 */
import { TIME_ZONE } from '@ordery/shared/constants';
import { getMessages, isLocale, localeFromAcceptLanguage, type Locale } from '@ordery/shared/i18n';
import { getRequestConfig } from 'next-intl/server';
import { cookies, headers } from 'next/headers';
import { allowedLocale, qrTokenFromPath, qrVenueLanguages } from '@/server/public/qr-locale';
import { LOCALE_COOKIE, LOCALE_HEADER, PATHNAME_HEADER } from './config';

async function preferredLocale(): Promise<Locale> {
  const requestHeaders = await headers();
  const fromPath = requestHeaders.get(LOCALE_HEADER);
  if (isLocale(fromPath)) return fromPath;
  const fromCookie = (await cookies()).get(LOCALE_COOKIE)?.value;
  if (isLocale(fromCookie)) return fromCookie;
  return localeFromAcceptLanguage(requestHeaders.get('accept-language'));
}

export async function resolveRequestLocale(): Promise<Locale> {
  const preferred = await preferredLocale();
  const qrToken = qrTokenFromPath((await headers()).get(PATHNAME_HEADER));
  return qrToken ? allowedLocale(preferred, await qrVenueLanguages(qrToken)) : preferred;
}

export default getRequestConfig(async () => {
  const locale = await resolveRequestLocale();
  return {
    locale,
    messages: getMessages(locale),
    timeZone: TIME_ZONE,
    onError(error) {
      // A missing key must never crash a page; it is logged and the key is shown instead.
      if (process.env.NODE_ENV !== 'production') console.warn(`[i18n] ${error.message}`);
    },
    getMessageFallback({ namespace, key }) {
      return namespace ? `${namespace}.${key}` : key;
    },
  };
});
