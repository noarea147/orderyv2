/**
 * `GET /home` — the aggregated home feed for a location (coarse lat/lng) or an area.
 *
 * banner (live sponsored `home_top` banner for the area) · featured (live `featured_home`
 * boosts covering the area, all flagged sponsored) · open now near you · events this week
 * (`event_highlight` boosts first) · top rated in the area (Bayesian average) · new on Tawla.
 * Sponsored placements served are counted as impressions server-side.
 */
import { type Prisma, prisma, readImage } from '@tawla/db';
import {
  bayesianAverage,
  boundingBox,
  haversineKm,
  scopeCoversLocation,
  translate,
  type BannerDto,
  type HomeFeed,
  type HomeQuery,
  type LatLng,
  type Locale,
  type VenueCard,
} from '@tawla/shared';
import { boostsForArea, liveBoosts, recordImpressions } from './boosts';
import { loadCardRows, toCard, type CardRow } from './cards';
import { areaLabel, resolveArea, type AnalyticsSourceCode, type Area } from './context';
import { listEvents } from './events';
import { loadHours, openStatusOf, type HoursBundle } from './hours';

const SECTION_SIZE = 10;
const FEATURED_MAX = 8;
/** "Near you" radius; widened when it holds too few venues. */
const NEAR_RADII_KM = [3, 8, 20];
const NEW_VENUE_DAYS = 120;

export interface HomeOptions {
  now: Date;
  locale: Locale;
  source: AnalyticsSourceCode;
}

async function areaVenueIds(area: Area, origin: LatLng | null): Promise<string[]> {
  const base: Prisma.VenueWhereInput = { status: 'published' };
  if (origin) {
    for (const radius of NEAR_RADII_KM) {
      const box = boundingBox(origin, radius);
      const rows = await prisma.venue.findMany({
        where: {
          ...base,
          lat: { gte: box.minLat, lte: box.maxLat },
          lng: { gte: box.minLng, lte: box.maxLng },
        },
        select: { id: true, lat: true, lng: true },
      });
      const inside = rows.filter((r) => haversineKm(origin, r) <= radius);
      if (inside.length >= 6 || radius === NEAR_RADII_KM[NEAR_RADII_KM.length - 1]) {
        return inside.map((r) => r.id);
      }
    }
  }
  const where: Prisma.VenueWhereInput = { ...base };
  if (area.governorate) where.governorate = area.governorate;
  if (area.neighborhood) where.neighborhood = { equals: area.neighborhood, mode: 'insensitive' };
  let rows = await prisma.venue.findMany({ where, select: { id: true }, take: 500 });
  // A neighborhood with few venues widens to its governorate.
  if (rows.length < 6 && area.neighborhood && area.governorate) {
    rows = await prisma.venue.findMany({
      where: { ...base, governorate: area.governorate },
      select: { id: true },
      take: 500,
    });
  }
  return rows.map((r) => r.id);
}

async function liveBanner(area: Area, now: Date): Promise<BannerDto | null> {
  const rows = await prisma.banner.findMany({
    where: {
      placement: 'home_top',
      // `approved` = approved by the admin but not paid yet (growth area): never shown.
      status: 'active',
      startsAt: { lte: now },
      endsAt: { gt: now },
    },
    orderBy: [{ impressions: 'asc' }, { id: 'asc' }],
    include: {
      targetVenue: { select: { slug: true, status: true } },
      venue: { select: { slug: true, status: true } },
    },
    take: 50,
  });
  const banner = rows.find((b) => {
    const scope = { kind: b.scopeKind, governorate: b.governorate, neighborhood: b.neighborhood };
    if (b.venue && b.venue.status !== 'published') return false;
    return area.governorate ? scopeCoversLocation(scope, area) : true;
  });
  const image = banner ? readImage(banner.image) : null;
  if (!banner || !image) return null;
  const target = banner.targetVenue?.status === 'published' ? banner.targetVenue.slug : null;
  return {
    id: banner.id,
    venueId: banner.venueId,
    image,
    targetUrl: banner.targetUrl,
    targetVenueSlug: target ?? (banner.venue?.status === 'published' ? banner.venue.slug : null),
    placement: banner.placement,
    scope: {
      kind: banner.scopeKind,
      governorate: banner.governorate,
      neighborhood: banner.neighborhood,
    },
    startsAt: banner.startsAt.toISOString(),
    endsAt: banner.endsAt.toISOString(),
    status: banner.status,
    impressions: banner.impressions,
    clicks: banner.clicks,
    sponsored: true,
  };
}

export async function homeFeed(query: HomeQuery, opts: HomeOptions): Promise<HomeFeed> {
  const { now, locale } = opts;
  const origin: LatLng | null =
    query.lat != null && query.lng != null ? { lat: query.lat, lng: query.lng } : null;
  const area = resolveArea(query);

  const [nearIds, featuredBoosts, banner, events] = await Promise.all([
    areaVenueIds(area, origin),
    liveBoosts('featured_home', now),
    liveBanner(area, now),
    listEvents(
      {
        limit: SECTION_SIZE,
        lat: query.lat,
        lng: query.lng,
        governorate: query.governorate,
        neighborhood: query.neighborhood,
        radius: origin ? 20 : undefined,
      } as Parameters<typeof listEvents>[0],
      { now, source: opts.source },
    ),
  ]);

  // Featured: boosts covering the area (any live one when the location is unknown), nearest first.
  // A whole-governorate feed (no neighborhood, e.g. the landing page's "Tunis") also holds the
  // boosts bought for one of its neighborhoods: that neighborhood is part of the area shown.
  const featured =
    area.governorate && !area.neighborhood
      ? featuredBoosts.filter((b) => b.scope.governorate === area.governorate)
      : boostsForArea(featuredBoosts, area, true);
  const featuredByVenue = new Map<string, string>();
  for (const b of featured)
    if (!featuredByVenue.has(b.venueId)) featuredByVenue.set(b.venueId, b.id);

  const allIds = [...new Set([...nearIds, ...featuredByVenue.keys()])];
  const newSince = new Date(now.getTime() - NEW_VENUE_DAYS * 86_400_000);
  const [rows, hours, newestRows] = await Promise.all([
    loadCardRows(allIds),
    loadHours(allIds, now),
    prisma.venue.findMany({
      where: {
        status: 'published',
        ...(nearIds.length > 0 ? { id: { in: nearIds } } : {}),
        OR: [
          { publishedAt: { gte: newSince } },
          { publishedAt: null, createdAt: { gte: newSince } },
        ],
      },
      orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
      select: { id: true },
      take: SECTION_SIZE,
    }),
  ]);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const card = (
    row: CardRow,
    h: HoursBundle,
    extra: { sponsored?: boolean; boostId?: string | null } = {},
  ): VenueCard => toCard(row, { status: openStatusOf(row.id, h), now, origin, ...extra });
  const dist = (row: CardRow) => (origin ? haversineKm(origin, row) : 0);

  const featuredCards = [...featuredByVenue.entries()]
    .map(([venueId, boostId]) => ({ row: byId.get(venueId), boostId }))
    .filter((f): f is { row: CardRow; boostId: string } => Boolean(f.row))
    .sort((a, b) => dist(a.row) - dist(b.row))
    .slice(0, FEATURED_MAX)
    .map((f) => card(f.row, hours, { sponsored: true, boostId: f.boostId }));

  const nearRows = nearIds.map((id) => byId.get(id)).filter((r): r is CardRow => Boolean(r));
  const bayes = (r: CardRow) => bayesianAverage(r.avgRating, r.reviewCount);
  const openNow = nearRows
    .filter((r) => openStatusOf(r.id, hours).isOpen)
    .sort((a, b) => (origin ? dist(a) - dist(b) : 0) || bayes(b) - bayes(a))
    .slice(0, SECTION_SIZE)
    .map((r) => card(r, hours));
  const topRated = nearRows
    .filter((r) => r.reviewCount > 0)
    .sort((a, b) => bayes(b) - bayes(a) || b.reviewCount - a.reviewCount)
    .slice(0, SECTION_SIZE)
    .map((r) => card(r, hours));

  let newVenues: VenueCard[];
  const newIds = newestRows.map((r) => r.id);
  if (newIds.length > 0) {
    const missing = newIds.filter((id) => !byId.has(id));
    const extraRows = await loadCardRows(missing);
    for (const r of extraRows) byId.set(r.id, r);
    const extraHours = missing.length > 0 ? await loadHours(missing, now) : hours;
    newVenues = newIds
      .map((id) => byId.get(id))
      .filter((r): r is CardRow => Boolean(r))
      .map((r) => card(r, missing.includes(r.id) ? extraHours : hours));
  } else {
    // Nothing recent: show the latest additions of the area anyway.
    newVenues = [...nearRows]
      .sort(
        (a, b) =>
          (b.publishedAt ?? b.createdAt).getTime() - (a.publishedAt ?? a.createdAt).getTime(),
      )
      .slice(0, SECTION_SIZE)
      .map((r) => card(r, hours));
  }

  recordImpressions(
    [
      ...featuredCards.map((c) => ({ venueId: c.id, boostId: c.boostId })),
      ...(banner ? [{ venueId: banner.venueId ?? '', bannerId: banner.id }] : []),
    ],
    opts.source,
    now,
  );

  return {
    area: {
      governorate: area.governorate,
      neighborhood: area.neighborhood,
      label: areaLabel(
        area,
        locale,
        translate(locale, origin ? 'publicApi.areaNearby' : 'publicApi.areaAll'),
      ),
    },
    banner,
    featured: featuredCards,
    openNow,
    eventsThisWeek: events.items,
    topRated,
    newVenues,
  };
}
