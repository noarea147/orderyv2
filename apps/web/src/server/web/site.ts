/**
 * Public web helpers shared by the `(site)` pages: absolute URLs, the request context of server
 * components (session, mocked clock, locale) and the cached venue page loader.
 */
import { LOCALES, isLocale, localDaysBetween, type Locale } from '@ordery/shared';
import { getLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { getSession } from '@/server/auth/session';
import { serverNow } from '@/server/clock';
import { env } from '@/server/env';
import { isApiError } from '@/server/errors';
import { listVenueEvents } from '@/server/public/events';
import { listVenueReviews } from '@/server/public/reviews';
import { getVenueDetail, getVenueMenu } from '@/server/public/venue';

/** Absolute URL on the public site (`NEXT_PUBLIC_APP_URL`). */
export function absoluteUrl(path = '/'): string {
  return `${env.appUrl}${path.startsWith('/') ? path : `/${path}`}`;
}

/** Locale of the current request, typed. */
export async function pageLocale(): Promise<Locale> {
  const locale = await getLocale();
  return isLocale(locale) ? locale : 'fr';
}

/** `{ fr: '/fr/…', ar: '/ar/…', en: '/en/…' }` for locale-prefixed paths. */
export function localeAlternates(pathFor: (locale: Locale) => string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const locale of LOCALES) out[locale] = pathFor(locale);
  return out;
}

/** Days since the menu was last updated (Africa/Tunis calendar days), null when unknown. */
export function menuAgeDays(menuUpdatedAt: string | null, now: Date): number | null {
  if (!menuUpdatedAt) return null;
  return Math.max(0, localDaysBetween(new Date(menuUpdatedAt), now));
}

/** Venue detail for the public page (one DB round per request: metadata + page share it). 404 otherwise. */
export const loadVenue = cache(async (slug: string) => {
  const [auth, now] = await Promise.all([getSession(), serverNow()]);
  try {
    const venue = await getVenueDetail(slug, { auth, now });
    return { venue, auth, now };
  } catch (error) {
    if (isApiError(error) && error.code === 'NOT_FOUND') notFound();
    throw error;
  }
});

/** Everything the venue page renders, loaded in parallel. */
export const loadVenuePage = cache(async (slug: string, locale: Locale) => {
  const { venue, auth, now } = await loadVenue(slug);
  const viewerId = auth.user?.id ?? null;
  const [menu, reviews, events] = await Promise.all([
    getVenueMenu(venue.id, {
      now,
      locale,
      menuUpdatedAt: venue.menuUpdatedAt ? new Date(venue.menuUpdatedAt) : null,
    }),
    listVenueReviews(
      venue.id,
      { sort: 'recent', limit: 10 },
      { locale, viewerId, withSummary: true },
    ),
    listVenueEvents(venue.id, now),
  ]);
  const membership = auth.memberships.venues.find((v) => v.id === venue.id) ?? null;
  return { venue, menu, reviews, events, auth, now, membership };
});
