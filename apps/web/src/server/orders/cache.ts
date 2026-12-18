/**
 * Cache of the QR web menu data. The menu tree is cached per venue + locale with the tag
 * `venue-menu:<venueId>`, and the cache key also carries a cheap "menu version" (latest menu /
 * item / venue update), so any write path — including ones that never call
 * `revalidateVenueMenu()` — is visible on the next request. `revalidateVenueMenu()` drops the
 * entries right away (call it after menu changes when you can).
 */
import { prisma } from '@ordery/db';
import { isMenuActive, type Locale, type TimeHM, type VenueMenuResponse } from '@ordery/shared';
import { revalidateTag, unstable_cache } from 'next/cache';
import { log } from '../logger';
import { getVenueMenu } from '../public/venue';

export const venueMenuTag = (venueId: string) => `venue-menu:${venueId}`;

/** Drops the cached QR menu of a venue (no-op outside a Next.js server, e.g. in tests / scripts). */
export function revalidateVenueMenu(venueId: string): void {
  try {
    revalidateTag(venueMenuTag(venueId));
  } catch (error) {
    log().debug({ err: error, venueId }, 'revalidateVenueMenu skipped (no Next.js cache)');
  }
}

/** Fingerprint of everything the menu shows: changes whenever an item, the menu or the venue changes. */
export async function menuVersion(venueId: string): Promise<string> {
  const [venue, items] = await Promise.all([
    prisma.venue.findUnique({
      where: { id: venueId },
      select: { menuUpdatedAt: true, updatedAt: true },
    }),
    prisma.menuItem.aggregate({
      where: { section: { menu: { venueId } } },
      _max: { updatedAt: true },
      _count: { _all: true },
    }),
  ]);
  return [
    venue?.menuUpdatedAt?.getTime() ?? 0,
    venue?.updatedAt.getTime() ?? 0,
    items._max.updatedAt?.getTime() ?? 0,
    items._count._all,
  ].join('.');
}

/**
 * The venue menu for the QR web menu, cached (5 min max, tag-invalidated, version-keyed).
 * `activeNow` and the menu order are recomputed for `now` after reading the cache.
 */
export async function getQrMenu(
  venueId: string,
  opts: { locale: Locale; now: Date },
): Promise<VenueMenuResponse> {
  const version = await menuVersion(venueId);
  const load = unstable_cache(
    async () => {
      const venue = await prisma.venue.findUnique({
        where: { id: venueId },
        select: { menuUpdatedAt: true },
      });
      return getVenueMenu(venueId, {
        now: opts.now,
        locale: opts.locale,
        menuUpdatedAt: venue?.menuUpdatedAt ?? null,
      });
    },
    ['qr-menu', venueId, opts.locale, version],
    { tags: [venueMenuTag(venueId)], revalidate: 300 },
  );
  let menu: VenueMenuResponse;
  try {
    menu = await load();
  } catch {
    // Outside a Next.js server (scripts, tests) there is no incremental cache.
    const venue = await prisma.venue.findUnique({ where: { id: venueId }, select: { menuUpdatedAt: true } });
    menu = await getVenueMenu(venueId, { ...opts, menuUpdatedAt: venue?.menuUpdatedAt ?? null });
  }
  const menus = menu.menus
    .map((m) => ({
      ...m,
      activeNow: isMenuActive(m.activeFrom as TimeHM | null, m.activeTo as TimeHM | null, opts.now),
    }))
    .sort((a, b) => Number(b.activeNow) - Number(a.activeNow) || Number(b.isDefault) - Number(a.isDefault));
  return { ...menu, menus };
}
