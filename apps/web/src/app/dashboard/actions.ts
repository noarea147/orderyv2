'use server';

import { cookies } from 'next/headers';
import { getSession, VENUE_COOKIE } from '@/server/auth/session';

/** Venue switcher: remembers which of the user's venues the dashboard works on. */
export async function switchVenueAction(venueId: string): Promise<{ ok: boolean }> {
  const { memberships } = await getSession();
  // Only venues the caller can actually manage may be selected.
  if (!memberships.venues.some((venue) => venue.id === venueId)) return { ok: false };
  (await cookies()).set(VENUE_COOKIE, venueId, {
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
    httpOnly: true,
  });
  return { ok: true };
}
