/**
 * `POST /analytics` ingestion on top of `trackEvents()`: drops boost ids that do not belong to the
 * event's venue (no counter inflation across venues), and counts banner clicks / impressions
 * (`meta.bannerId`) on the `Banner` row.
 */
import { prisma } from '@ordery/db';
import { trackEvents, type TrackedEvent } from '../analytics';

export async function ingestAnalytics(
  events: TrackedEvent[],
  now: Date,
): Promise<{ accepted: number }> {
  const boostIds = [
    ...new Set(
      events.map((e) => e.meta?.boostId).filter((v): v is string => typeof v === 'string'),
    ),
  ];
  const bannerIds = [
    ...new Set(
      events.map((e) => e.meta?.bannerId).filter((v): v is string => typeof v === 'string'),
    ),
  ];
  const [boosts, banners] = await Promise.all([
    boostIds.length > 0
      ? prisma.boost.findMany({
          where: { id: { in: boostIds } },
          select: { id: true, venueId: true },
        })
      : Promise.resolve([]),
    bannerIds.length > 0
      ? prisma.banner.findMany({
          where: { id: { in: bannerIds } },
          select: { id: true, venueId: true, targetVenueId: true },
        })
      : Promise.resolve([]),
  ]);
  const boostVenue = new Map(boosts.map((b) => [b.id, b.venueId]));
  const bannerById = new Map(banners.map((b) => [b.id, b]));

  const clean: TrackedEvent[] = [];
  const bannerClicks = new Map<string, number>();
  const bannerViews = new Map<string, number>();
  for (const event of events) {
    const meta = event.meta ? { ...event.meta } : undefined;
    if (
      meta &&
      typeof meta.boostId === 'string' &&
      boostVenue.get(meta.boostId) !== event.venueId
    ) {
      delete meta.boostId;
    }
    if (meta && typeof meta.bannerId === 'string') {
      const banner = bannerById.get(meta.bannerId);
      if (!banner) delete meta.bannerId;
      else if (event.type === 'boost_click')
        bannerClicks.set(banner.id, (bannerClicks.get(banner.id) ?? 0) + 1);
      else if (event.type === 'boost_impression')
        bannerViews.set(banner.id, (bannerViews.get(banner.id) ?? 0) + 1);
    }
    clean.push({ ...event, meta });
  }
  const result = await trackEvents(clean, now);
  await Promise.all([
    ...[...bannerClicks].map(([id, n]) =>
      prisma.banner.update({ where: { id }, data: { clicks: { increment: n } } }),
    ),
    ...[...bannerViews].map(([id, n]) =>
      prisma.banner.update({ where: { id }, data: { impressions: { increment: n } } }),
    ),
  ]);
  return result;
}
