/**
 * Shared helpers of the business API: venue resolution for nested resources, menu bookkeeping
 * (price level, `menuUpdatedAt`) and the price-change log.
 */
import { prisma, type Prisma } from '@ordery/db';
import { derivePriceLevel, type Action } from '@ordery/shared';
import type { AuthContext } from '../auth/context';
import { markPhysicalMenusOutOfSync, type MarkOutOfSyncResult } from '../physical-menu-sync';
import { requireVenueAccessVia, type VenueRef } from '../rbac';

export type Db = Prisma.TransactionClient | typeof prisma;

/** Venue id of each nested entity kind (null when it does not exist). */
export const venueIdOf = {
  menu: (id: string) =>
    prisma.menu
      .findUnique({ where: { id }, select: { venueId: true } })
      .then((r) => r?.venueId ?? null),
  section: (id: string) =>
    prisma.menuSection
      .findUnique({ where: { id }, select: { menu: { select: { venueId: true } } } })
      .then((r) => r?.menu.venueId ?? null),
  item: (id: string) =>
    prisma.menuItem
      .findUnique({
        where: { id },
        select: { section: { select: { menu: { select: { venueId: true } } } } },
      })
      .then((r) => r?.section.menu.venueId ?? null),
  variant: (id: string) =>
    prisma.itemVariant
      .findUnique({
        where: { id },
        select: {
          item: { select: { section: { select: { menu: { select: { venueId: true } } } } } },
        },
      })
      .then((r) => r?.item.section.menu.venueId ?? null),
  option: (id: string) =>
    prisma.itemOption
      .findUnique({
        where: { id },
        select: {
          item: { select: { section: { select: { menu: { select: { venueId: true } } } } } },
        },
      })
      .then((r) => r?.item.section.menu.venueId ?? null),
  photo: (id: string) =>
    prisma.photo
      .findUnique({ where: { id }, select: { venueId: true } })
      .then((r) => r?.venueId ?? null),
  event: (id: string) =>
    prisma.event
      .findUnique({ where: { id }, select: { venueId: true } })
      .then((r) => r?.venueId ?? null),
  table: (id: string) =>
    prisma.table
      .findUnique({ where: { id }, select: { venueId: true } })
      .then((r) => r?.venueId ?? null),
  review: (id: string) =>
    prisma.review
      .findUnique({ where: { id }, select: { venueId: true } })
      .then((r) => r?.venueId ?? null),
  staff: (id: string) =>
    prisma.venueStaff
      .findUnique({ where: { id }, select: { venueId: true } })
      .then((r) => r?.venueId ?? null),
  invite: (id: string) =>
    prisma.staffInvite
      .findUnique({ where: { id }, select: { venueId: true } })
      .then((r) => r?.venueId ?? null),
  specialHours: (id: string) =>
    prisma.specialHours
      .findUnique({ where: { id }, select: { venueId: true } })
      .then((r) => r?.venueId ?? null),
} as const;

export type NestedKind = keyof typeof venueIdOf;

/** `requireVenueAccessVia` for a nested entity id: 404 when missing or unrelated, 403 when the role lacks `action`. */
export function requireAccessTo(
  auth: AuthContext,
  kind: NestedKind,
  id: string,
  action: Action,
): Promise<VenueRef> {
  return requireVenueAccessVia(auth, action, () => venueIdOf[kind](id));
}

/**
 * After any menu edit: bump `Venue.menuUpdatedAt` ("menu last updated X days ago", ranking recency)
 * and re-derive `Venue.priceLevel` from the median item price per section.
 */
export async function touchVenueMenu(venueId: string, at: Date, db: Db = prisma): Promise<void> {
  const sections = await db.menuSection.findMany({
    where: { menu: { venueId } },
    select: {
      items: { select: { priceMillimes: true, variants: { select: { priceMillimes: true } } } },
    },
  });
  const priceLevel = derivePriceLevel(
    sections.map((s) => ({
      // An item with variants counts with its cheapest variant (the price customers see first).
      itemPricesMillimes: s.items.map((i) =>
        i.variants.length > 0
          ? Math.min(...i.variants.map((v) => v.priceMillimes))
          : i.priceMillimes,
      ),
    })),
  );
  await db.venue.update({ where: { id: venueId }, data: { menuUpdatedAt: at, priceLevel } });
}

export interface PriceChangeRow {
  itemId?: string | null;
  variantId?: string | null;
  oldMillimes: number;
  newMillimes: number;
}

/**
 * Logs price changes (one `PriceChange` row each, unchanged prices skipped) and flags the affected
 * physical menus out of sync. Every price write path (single, bulk, import, variant edits) calls it.
 */
export async function recordPriceChanges(
  venueId: string,
  rows: readonly PriceChangeRow[],
  changedById: string | null,
  at: Date,
  db: Db = prisma,
): Promise<{ logged: number; sync: MarkOutOfSyncResult }> {
  const changed = rows.filter((r) => r.oldMillimes !== r.newMillimes);
  if (changed.length > 0) {
    await db.priceChange.createMany({
      data: changed.map((r) => ({
        venueId,
        itemId: r.itemId ?? null,
        variantId: r.variantId ?? null,
        oldMillimes: r.oldMillimes,
        newMillimes: r.newMillimes,
        changedById,
        changedAt: at,
      })),
    });
  }
  const sync = await markPhysicalMenusOutOfSync(
    {
      venueId,
      itemIds: changed.map((r) => r.itemId).filter((v): v is string => !!v),
      variantIds: changed.map((r) => r.variantId).filter((v): v is string => !!v),
    },
    { db },
  );
  return { logged: changed.length, sync };
}

/** Writes `order = index` for the given ids (all must belong to the parent, checked by the caller). */
export async function applyOrder(
  ids: readonly string[],
  update: (id: string, order: number) => Prisma.PrismaPromise<unknown>,
): Promise<void> {
  await prisma.$transaction(ids.map((id, index) => update(id, index)));
}

/** Caller's role at a venue (`owner` | `manager` | `waiter` | `editor`), `admin` for admins, else null. */
export function roleAt(auth: AuthContext, venueId: string): string | null {
  const membership = auth.memberships.venues.find((v) => v.id === venueId);
  if (membership) return membership.role;
  return auth.isAdmin ? 'admin' : null;
}
