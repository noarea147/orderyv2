/**
 * Languages a venue shows its QR menu in (dashboard → Settings → Display). The i18n request config
 * uses it for every `/q/<token>…` page, so `<html lang dir>`, messages and item names all agree.
 */
import { prisma } from '@ordery/db';
import { isLocale, type Locale } from '@ordery/shared/i18n';
import { cache } from 'react';

/** `/q/<token>` and its sub-pages → `<token>`; null for every other path. */
export function qrTokenFromPath(pathname: string | null): string | null {
  return /^\/q\/([^/?#]+)/.exec(pathname ?? '')?.[1] ?? null;
}

/** The visitor's language when the venue shows it, otherwise the venue's first language. */
export function allowedLocale(preferred: Locale, languages: readonly string[]): Locale {
  const allowed = languages.filter(isLocale);
  if (allowed.length === 0 || allowed.includes(preferred)) return preferred;
  return allowed[0] as Locale;
}

/** Languages of the venue behind a table or venue QR token (empty for an unknown token). */
export const qrVenueLanguages = cache(async (token: string): Promise<string[]> => {
  const table = await prisma.table.findUnique({
    where: { qrToken: token },
    select: { venue: { select: { languages: true } } },
  });
  if (table) return table.venue.languages;
  const venue = await prisma.venue.findUnique({ where: { qrToken: token }, select: { languages: true } });
  return venue?.languages ?? [];
});
