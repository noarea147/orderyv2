/**
 * Live boosts / banners for public feeds, and server-side impression counting.
 * A boost is live when `status = active` and `startsAt <= now < endsAt` (ctx.now, mockable).
 */
import { prisma, type BoostType } from '@ordery/db';
import { scopeCoversLocation, type AreaScope } from '@ordery/shared';
import { trackEvents, type TrackedEvent } from '../analytics';
import { log } from '../logger';
import type { Area } from './context';
import type { AnalyticsSourceCode } from './context';

export interface LiveBoost {
  id: string;
  venueId: string;
  eventId: string | null;
  type: BoostType;
  scope: AreaScope;
  startsAt: Date;
}

export async function liveBoosts(
  type: BoostType,
  now: Date,
  where: { venueIds?: string[]; eventIds?: string[] } = {},
): Promise<LiveBoost[]> {
  const rows = await prisma.boost.findMany({
    where: {
      type,
      status: 'active',
      startsAt: { lte: now },
      endsAt: { gt: now },
      venue: { status: 'published' },
      ...(where.venueIds ? { venueId: { in: where.venueIds } } : {}),
      ...(where.eventIds ? { eventId: { in: where.eventIds } } : {}),
    },
    orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      venueId: true,
      eventId: true,
      type: true,
      scopeKind: true,
      governorate: true,
      neighborhood: true,
      startsAt: true,
    },
  });
  return rows.map((r) => ({
    id: r.id,
    venueId: r.venueId,
    eventId: r.eventId,
    type: r.type,
    startsAt: r.startsAt,
    scope: { kind: r.scopeKind, governorate: r.governorate, neighborhood: r.neighborhood },
  }));
}

/** Boosts whose scope covers the area (all of them when the area is unknown and `anyWhenUnknown`). */
export function boostsForArea<T extends { scope: AreaScope }>(
  boosts: T[],
  area: Area,
  anyWhenUnknown = false,
): T[] {
  if (!area.governorate) return anyWhenUnknown ? boosts : [];
  return boosts.filter((b) => scopeCoversLocation(b.scope, area));
}

/**
 * Counts `boost_impression` events for sponsored placements that were just served (batched,
 * fire-and-forget: a failing insert never breaks the feed). Banner impressions bump the banner
 * counter directly (admin promos have no venue to attach an analytics row to).
 */
export function recordImpressions(
  items: { venueId: string; boostId?: string | null; bannerId?: string | null }[],
  source: AnalyticsSourceCode,
  now: Date,
): void {
  const events: TrackedEvent[] = [];
  const bannerIds: string[] = [];
  for (const item of items) {
    if (item.boostId) {
      events.push({
        venueId: item.venueId,
        type: 'boost_impression',
        source,
        meta: { boostId: item.boostId },
        at: now,
      });
    }
    if (item.bannerId) bannerIds.push(item.bannerId);
  }
  if (events.length > 0) void trackEvents(events, now);
  if (bannerIds.length > 0) {
    void prisma.banner
      .updateMany({ where: { id: { in: bannerIds } }, data: { impressions: { increment: 1 } } })
      .catch((err: unknown) => log().warn({ err }, 'banner impression update failed'));
  }
}
