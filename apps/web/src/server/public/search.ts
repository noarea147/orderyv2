/**
 * `GET /venues` — venue search.
 *
 * 1. SQL candidate query on published venues: bbox, or radius (bounding-box prefilter on the
 *    `(status, lat, lng)` index + exact Haversine), area, types, amenities, price level, rating and
 *    text (every query token must appear in the venue's `searchText`, in one menu item's
 *    `searchText`, or the query names a venue type). Accent-insensitive via `normalizeText`.
 * 2. Open status with the shared engine (special hours + Ramadan), `openNow` filter.
 * 3. Ranking with the shared recommended score; up to 2 live `top_search` boosts covering the
 *    searched area are pinned on top and flagged `sponsored`.
 * 4. Matched menu items ("ojja · 6,500 DT") for text queries.
 */
import { Prisma, prisma } from '@ordery/db';
import {
  VENUE_TYPES,
  VENUE_TYPE_LABELS,
  boundingBox,
  normalizeText,
  pickTranslation,
  sortVenues,
  tokenize,
  type BannerDto,
  type LatLng,
  type Locale,
  type Paginated,
  type RankableVenue,
  type VenueCard,
  type VenueSearchQuery,
  type VenueType,
} from '@ordery/shared';
import { ApiError } from '../errors';
import { decodeOffset, paginateOffset } from '../pagination';
import { liveBanner } from './banners';
import { boostsForArea, liveBoosts, recordImpressions } from './boosts';
import { loadCardRows, planPriorityOf, toCard, type CardRow } from './cards';
import { findCatalogNeighborhood } from '../admin/content';
import { resolveArea, type AnalyticsSourceCode, type Area } from './context';
import { loadHours, openStatusOf } from './hours';

/** Hard cap on candidates ranked in memory (the radius / area filters keep it far below). */
const MAX_CANDIDATES = 1500;
const MAX_MATCHED_ITEMS = 3;

export interface SearchOptions {
  locale: Locale;
  now: Date;
  source: AnalyticsSourceCode;
  /** The caller renders `search_inline` banners: add one to the first page and count its impression. */
  withBanner?: boolean;
}

export interface VenueSearchResult extends Paginated<VenueCard> {
  /** Total number of matching venues (all pages). */
  total: number;
  /** Area used for sponsored placements (explicit params, bbox center or coordinates). */
  area: Area;
  /** Sponsored `search_inline` banner, first page of list searches only (never for a map viewport). */
  banner: BannerDto | null;
}

interface Bbox {
  minLat: number;
  minLng: number;
  maxLat: number;
  maxLng: number;
}

/**
 * `minLat,minLng,maxLat,maxLng` (shared schema). Tunisia's latitudes (30–38) and longitudes
 * (7–12) never overlap, so a `minLng,minLat,maxLng,maxLat` box (GeoJSON order) is also accepted.
 */
export function parseBbox(value: string): Bbox {
  const parts = value.split(',').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
    throw new ApiError('VALIDATION_ERROR', 'Invalid bbox', {
      details: { fieldErrors: { bbox: ['invalid_bbox'] } },
    });
  }
  let [a, b, c, d] = parts as [number, number, number, number];
  // GeoJSON order inside Tunisia: first value is a longitude (< 13), second a latitude (> 29).
  if (a < 13 && b > 29 && c < 13 && d > 29) [a, b, c, d] = [b, a, d, c];
  const box = {
    minLat: Math.min(a, c),
    minLng: Math.min(b, d),
    maxLat: Math.max(a, c),
    maxLng: Math.max(b, d),
  };
  if (box.minLat < -90 || box.maxLat > 90 || box.minLng < -180 || box.maxLng > 180) {
    throw new ApiError('VALIDATION_ERROR', 'Invalid bbox', {
      details: { fieldErrors: { bbox: ['invalid_bbox'] } },
    });
  }
  return box;
}

function likePattern(token: string): string {
  return `%${token.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
}

/** Venue types whose code or label (any language) matches the query, e.g. "rooftop", "مقهى". */
export function typesMatchingQuery(query: string): VenueType[] {
  const q = normalizeText(query);
  if (q.length < 3) return [];
  return VENUE_TYPES.filter((type) => {
    const names = [type.replace(/_/g, ' '), ...Object.values(VENUE_TYPE_LABELS[type])].map(
      normalizeText,
    );
    return names.some((n) => n === q || n.startsWith(q) || (q.includes(n) && n.length >= 4));
  });
}

function distanceSql(origin: LatLng): Prisma.Sql {
  return Prisma.sql`(6371 * 2 * asin(sqrt(
    power(sin(radians(v."lat" - ${origin.lat}) / 2), 2) +
    cos(radians(${origin.lat})) * cos(radians(v."lat")) *
    power(sin(radians(v."lng" - ${origin.lng}) / 2), 2))))`;
}

interface Candidate {
  id: string;
  venue_match: boolean;
}

async function findCandidates(
  query: VenueSearchQuery,
  area: Area,
  origin: LatLng | null,
  bbox: Bbox | null,
  tokens: string[],
  queryTypes: VenueType[],
): Promise<Candidate[]> {
  const where: Prisma.Sql[] = [Prisma.sql`v."status" = 'published'`];
  if (bbox) {
    where.push(Prisma.sql`v."lat" BETWEEN ${bbox.minLat} AND ${bbox.maxLat}`);
    where.push(Prisma.sql`v."lng" BETWEEN ${bbox.minLng} AND ${bbox.maxLng}`);
  } else if (origin && !query.governorate && !query.neighborhood) {
    const box = boundingBox(origin, query.radius);
    where.push(Prisma.sql`v."lat" BETWEEN ${box.minLat} AND ${box.maxLat}`);
    where.push(Prisma.sql`v."lng" BETWEEN ${box.minLng} AND ${box.maxLng}`);
    where.push(Prisma.sql`${distanceSql(origin)} <= ${query.radius}`);
  }
  if (query.governorate) where.push(Prisma.sql`v."governorate" = ${query.governorate}`);
  if (query.neighborhood) {
    const names = [
      ...new Set([
        query.neighborhood.trim().toLowerCase(),
        (area.neighborhood ?? '').toLowerCase(),
      ]),
    ].filter(Boolean);
    where.push(Prisma.sql`lower(v."neighborhood") IN (${Prisma.join(names)})`);
  }
  if (query.types?.length) where.push(Prisma.sql`v."types" && ${query.types}::text[]`);
  if (query.amenities?.length) where.push(Prisma.sql`v."amenities" @> ${query.amenities}::text[]`);
  if (query.priceLevel?.length) {
    where.push(
      Prisma.sql`COALESCE(v."priceLevelOverride", v."priceLevel") IN (${Prisma.join(query.priceLevel)})`,
    );
  }
  if (query.minRating != null) where.push(Prisma.sql`v."avgRating" >= ${query.minRating}`);

  let venueMatch = Prisma.sql`TRUE`;
  if (tokens.length > 0) {
    venueMatch = Prisma.join(
      tokens.map((t) => Prisma.sql`v."searchText" LIKE ${likePattern(t)}`),
      ' AND ',
    );
    const itemMatch = Prisma.join(
      tokens.map((t) => Prisma.sql`i."searchText" LIKE ${likePattern(t)}`),
      ' AND ',
    );
    const typeMatch =
      queryTypes.length > 0 ? Prisma.sql`v."types" && ${queryTypes}::text[]` : Prisma.sql`FALSE`;
    where.push(Prisma.sql`((${venueMatch}) OR (${typeMatch}) OR EXISTS (
      SELECT 1 FROM "MenuItem" i
        JOIN "MenuSection" s ON s."id" = i."sectionId"
        JOIN "Menu" m ON m."id" = s."menuId"
       WHERE m."venueId" = v."id" AND ${itemMatch}))`);
  }
  return prisma.$queryRaw<Candidate[]>(Prisma.sql`
    SELECT v."id", (${venueMatch}) AS venue_match
      FROM "Venue" v
     WHERE ${Prisma.join(where, ' AND ')}
     LIMIT ${MAX_CANDIDATES}`);
}

interface MatchedItem {
  id: string;
  venueId: string;
  names: string[];
  item: NonNullable<VenueCard['matchedItems']>[number];
}

async function findMatchedItems(
  venueIds: string[],
  tokens: string[],
  locale: Locale,
): Promise<Map<string, MatchedItem[]>> {
  const out = new Map<string, MatchedItem[]>();
  if (venueIds.length === 0 || tokens.length === 0) return out;
  const rows = await prisma.menuItem.findMany({
    where: {
      section: { menu: { venueId: { in: venueIds } } },
      AND: tokens.map((t) => ({ searchText: { contains: t } })),
    },
    select: {
      id: true,
      name: true,
      priceMillimes: true,
      available: true,
      order: true,
      section: { select: { order: true, menu: { select: { venueId: true, isDefault: true } } } },
      variants: { select: { priceMillimes: true } },
    },
    take: 2000,
  });
  const q = normalizeText(tokens.join(' '));
  for (const row of rows) {
    const venueId = row.section.menu.venueId;
    const name = pickTranslation(row.name, locale);
    const variantPrices = row.variants.map((v) => v.priceMillimes);
    const list = out.get(venueId) ?? [];
    list.push({
      id: row.id,
      venueId,
      names: Object.values((row.name ?? {}) as Record<string, string>).filter(
        (s) => typeof s === 'string',
      ),
      item: {
        id: row.id,
        name,
        priceMillimes: variantPrices.length > 0 ? Math.min(...variantPrices) : row.priceMillimes,
        hasVariants: variantPrices.length > 0,
        available: row.available,
      },
    });
    out.set(venueId, list);
  }
  // Best first: exact / prefix name matches, available items, then menu order.
  for (const [venueId, list] of out) {
    const scoreOf = (m: MatchedItem): number => {
      const n = normalizeText(m.item.name);
      return (n === q ? 3 : n.startsWith(q) ? 2 : 1) + (m.item.available ? 0.5 : 0);
    };
    list.sort((a, b) => scoreOf(b) - scoreOf(a));
    out.set(venueId, list);
  }
  return out;
}

export async function searchVenues(
  query: VenueSearchQuery,
  opts: SearchOptions,
): Promise<VenueSearchResult> {
  const { now, locale } = opts;
  const offset = decodeOffset(query.cursor);
  const bbox = query.bbox ? parseBbox(query.bbox) : null;
  const origin: LatLng | null =
    query.lat != null && query.lng != null
      ? { lat: query.lat, lng: query.lng }
      : bbox
        ? { lat: (bbox.minLat + bbox.maxLat) / 2, lng: (bbox.minLng + bbox.maxLng) / 2 }
        : null;
  // Neighborhoods the admin added are not in the shared constants `resolveArea` knows.
  const hood = query.neighborhood ? await findCatalogNeighborhood(query.neighborhood, query.governorate) : undefined;
  const area = resolveArea({
    governorate: query.governorate ?? hood?.governorate,
    neighborhood: hood?.name ?? query.neighborhood,
    lat: origin?.lat,
    lng: origin?.lng,
  });
  const text = query.q?.trim() ?? '';
  const tokens = tokenize(normalizeText(text))
    .filter((t) => t.length > 0)
    .slice(0, 6);
  const queryTypes = tokens.length > 0 ? typesMatchingQuery(text) : [];

  const candidates = await findCandidates(query, area, origin, bbox, tokens, queryTypes);
  const ids = candidates.map((c) => c.id);
  const [rows, hours, matched, topSearch, mapPins] = await Promise.all([
    loadCardRows(ids),
    loadHours(ids, now),
    findMatchedItems(ids, tokens, locale),
    liveBoosts('top_search', now, { venueIds: ids }),
    liveBoosts('map_pin', now, { venueIds: ids }),
  ]);

  const statuses = new Map(rows.map((r) => [r.id, openStatusOf(r.id, hours)]));
  const filtered = query.openNow ? rows.filter((r) => statuses.get(r.id)?.isOpen) : rows;

  const pinBoost = new Map<string, string>();
  for (const b of boostsForArea(topSearch, area))
    if (!pinBoost.has(b.venueId)) pinBoost.set(b.venueId, b.id);
  const pinBoostIds = new Map<string, string>();
  for (const b of boostsForArea(mapPins, area, true))
    if (!pinBoostIds.has(b.venueId)) pinBoostIds.set(b.venueId, b.id);

  type Rankable = RankableVenue & { row: CardRow };
  const rankables: Rankable[] = filtered.map((row) => ({
    row,
    id: row.id,
    name: row.name,
    neighborhood: row.neighborhood,
    city: row.city,
    types: row.types.flatMap((t) => {
      const labels = VENUE_TYPE_LABELS[t as VenueType];
      return labels ? [labels.fr, labels.en, labels.ar] : [t];
    }),
    itemNames: (matched.get(row.id) ?? []).flatMap((m) => m.names),
    lat: row.lat,
    lng: row.lng,
    avgRating: row.avgRating,
    reviewCount: row.reviewCount,
    menuUpdatedAt: row.menuUpdatedAt,
    priceLevel: row.priceLevelOverride ?? row.priceLevel,
    hasTopSearchBoost: pinBoost.has(row.id),
    planPriority: planPriorityOf(row),
  }));
  // Type labels are part of `types`, so type-only matches ("rooftop") keep a relevance > 0.
  const ranked = sortVenues(rankables, query.sort, { query: text, origin, now });
  const page = paginateOffset(ranked, offset, query.limit);
  const mapMode = Boolean(bbox);

  const items = page.items.map((r) => {
    const row = r.venue.row;
    const pinnedBoostId = r.sponsored ? (pinBoost.get(row.id) ?? null) : null;
    const mapBoostId = pinBoostIds.get(row.id) ?? null;
    const sponsored = r.sponsored || (mapMode && Boolean(mapBoostId));
    return toCard(row, {
      status: statuses.get(row.id)!,
      now,
      origin: query.lat != null && query.lng != null ? origin : null,
      sponsored,
      boostId: pinnedBoostId ?? (sponsored ? mapBoostId : null),
      highlightedPin: Boolean(mapBoostId),
      matchedItems:
        tokens.length > 0 && matched.has(row.id)
          ? (matched.get(row.id) ?? []).slice(0, MAX_MATCHED_ITEMS).map((m) => m.item)
          : undefined,
    });
  });

  const banner =
    opts.withBanner && offset === 0 && !mapMode && items.length > 0
      ? await liveBanner('search_inline', area, now)
      : null;

  recordImpressions(
    [
      ...items
        .filter((c) => c.sponsored && c.boostId)
        .map((c) => ({ venueId: c.id, boostId: c.boostId })),
      ...(banner ? [{ venueId: banner.venueId ?? '', bannerId: banner.id }] : []),
    ],
    opts.source,
    now,
  );
  return { items, nextCursor: page.nextCursor, total: ranked.length, area, banner };
}
