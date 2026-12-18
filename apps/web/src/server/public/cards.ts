/**
 * Venue cards (`VenueCard` of @ordery/shared): one Prisma select, open status, distance and the
 * sponsored flags, shared by search, home, favorites and the map.
 */
import { prisma, readImage, type Prisma } from '@ordery/db';
import {
  describeOpenStatus,
  effectivePriceLevel,
  hasFeature,
  haversineMeters,
  resolvePlanLimits,
  type LatLng,
  type OpenStatus,
  type PlanCode,
  type VenueCard,
} from '@ordery/shared';
import { loadHours, openStatusOf, type HoursBundle } from './hours';

export const CARD_SELECT = {
  id: true,
  slug: true,
  name: true,
  types: true,
  governorate: true,
  city: true,
  neighborhood: true,
  lat: true,
  lng: true,
  coverImage: true,
  logo: true,
  priceLevel: true,
  priceLevelOverride: true,
  avgRating: true,
  reviewCount: true,
  verified: true,
  menuUpdatedAt: true,
  publishedAt: true,
  createdAt: true,
  business: { select: { plan: { select: { code: true, limits: true } } } },
} satisfies Prisma.VenueSelect;

export type CardRow = Prisma.VenueGetPayload<{ select: typeof CARD_SELECT }>;

const PLAN_PRIORITY: Record<string, number> = { free: 0, pro: 1, premium: 2 };

export function planPriorityOf(row: Pick<CardRow, 'business'>): number {
  return PLAN_PRIORITY[row.business.plan.code] ?? 0;
}

export function showBrandingOf(plan: { code: string; limits: unknown }): boolean {
  return !hasFeature(resolvePlanLimits(plan.code as PlanCode, plan.limits), 'noBranding');
}

export function priceLevelOf(row: {
  priceLevel: number | null;
  priceLevelOverride: number | null;
}) {
  const level = effectivePriceLevel(
    row.priceLevel as 1 | 2 | 3 | 4 | null,
    row.priceLevelOverride as 1 | 2 | 3 | 4 | null,
  );
  return (level ?? null) as 1 | 2 | 3 | 4 | null;
}

export function openStatusDto(status: OpenStatus): VenueCard['openStatus'] {
  return {
    isOpen: status.isOpen,
    closesAt: status.closesAt ? status.closesAt.toISOString() : null,
    opensAt: status.opensAt ? status.opensAt.toISOString() : null,
    reason: status.reason,
    note: status.note ?? null,
  };
}

export interface CardExtras {
  status: OpenStatus;
  now: Date;
  origin?: LatLng | null;
  sponsored?: boolean;
  boostId?: string | null;
  highlightedPin?: boolean;
  matchedItems?: VenueCard['matchedItems'];
}

export function toCard(row: CardRow, extras: CardExtras): VenueCard {
  const label = describeOpenStatus(extras.status, extras.now);
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    types: row.types as VenueCard['types'],
    governorate: row.governorate as VenueCard['governorate'],
    city: row.city,
    neighborhood: row.neighborhood,
    lat: row.lat,
    lng: row.lng,
    coverImage: readImage(row.coverImage),
    logo: readImage(row.logo),
    priceLevel: priceLevelOf(row),
    avgRating: Math.round(row.avgRating * 10) / 10,
    reviewCount: row.reviewCount,
    verified: row.verified,
    openStatus: openStatusDto(extras.status),
    statusLabel: label,
    distanceMeters: extras.origin ? Math.round(haversineMeters(extras.origin, row)) : null,
    sponsored: extras.sponsored ?? false,
    boostId: extras.boostId ?? null,
    ...(extras.highlightedPin ? { highlightedPin: true } : {}),
    ...(extras.matchedItems ? { matchedItems: extras.matchedItems } : {}),
    menuUpdatedAt: row.menuUpdatedAt ? row.menuUpdatedAt.toISOString() : null,
  };
}

/** Loads card rows (published venues only) keeping the order of `ids`. */
export async function loadCardRows(ids: string[]): Promise<CardRow[]> {
  if (ids.length === 0) return [];
  const rows = await prisma.venue.findMany({
    where: { id: { in: ids }, status: 'published' },
    select: CARD_SELECT,
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.map((id) => byId.get(id)).filter((r): r is CardRow => Boolean(r));
}

/** Cards for venue ids, in order (hours loaded in one go). */
export async function cardsFor(
  ids: string[],
  opts: { now: Date; origin?: LatLng | null; hours?: HoursBundle },
): Promise<VenueCard[]> {
  const rows = await loadCardRows(ids);
  const hours =
    opts.hours ??
    (await loadHours(
      rows.map((r) => r.id),
      opts.now,
    ));
  return rows.map((row) =>
    toCard(row, { status: openStatusOf(row.id, hours), now: opts.now, origin: opts.origin }),
  );
}
