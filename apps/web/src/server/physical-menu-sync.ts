/**
 * Digital ↔ physical menu sync (spec §8.4). The ONE function every price / layout change calls:
 *
 *   await markPhysicalMenusOutOfSync({ venueId, itemIds, variantIds }, { db: tx });
 *
 * It recomputes, for every physical menu of the venue that is being tracked (status in
 * `PHYSICAL_MENU_SYNC_STATUSES`), the cached `outOfSyncCount` (slots whose tiles no longer show
 * the digital price) and `layoutChanged` (items added to / removed from / renamed on the printed
 * scope since printing). `PhysicalMenuSlot` stays the source of truth; this only refreshes caches.
 * Owners and managers get an in-app notification when a menu goes from "in sync" to "out of sync".
 */
import { prisma, readTranslations, type Prisma } from '@ordery/db';
import {
  PHYSICAL_MENU_SYNC_STATUSES,
  detectLayoutChange,
  slotKey,
  tilesToMillimes,
  type PriceSlotFormat,
} from '@ordery/shared';
import { log } from './logger';
import { notifyMany, venueRecipients } from './notifications';

type Db = Prisma.TransactionClient | typeof prisma;

export interface PhysicalMenuChange {
  venueId: string;
  /** Items whose price / name / existence changed (informational: every tracked menu of the venue is recomputed). */
  itemIds?: readonly string[];
  variantIds?: readonly string[];
}

export interface PhysicalMenuSyncState {
  id: string;
  outOfSyncCount: number;
  layoutChanged: boolean;
  /** Previous cached values, to tell what changed. */
  previous: { outOfSyncCount: number; layoutChanged: boolean };
}

export interface MarkOutOfSyncResult {
  /** Tracked physical menus that were recomputed. */
  orders: PhysicalMenuSyncState[];
  /** Menus that now need a swap or a reprint and did not before (or need more swaps than before). */
  affected: number;
}

/**
 * Label printed on a slot, in each language: the item name, or `"<item> — <variant>"`.
 * Physical-menu order creation must use the same helper so rename detection works.
 */
export function physicalSlotLabel(
  itemName: unknown,
  variant?: { name: string; nameAr?: string | null; nameEn?: string | null } | null,
): { fr: string; ar?: string; en?: string } {
  const t = readTranslations(itemName);
  if (!variant) {
    return { fr: t.fr ?? '', ...(t.ar ? { ar: t.ar } : {}), ...(t.en ? { en: t.en } : {}) };
  }
  return {
    fr: `${t.fr ?? ''} — ${variant.name}`,
    ...(t.ar ? { ar: `${t.ar} — ${variant.nameAr ?? variant.name}` } : {}),
    ...(t.en ? { en: `${t.en} — ${variant.nameEn ?? variant.name}` } : {}),
  };
}

/**
 * Items created after this moment are "added" to the printed menu. The approval re-checks that the
 * proof matches the selected content, so what existed then and is not printed was left out on purpose.
 */
export function layoutCutoff(order: { proofApprovedAt: Date | null; createdAt: Date }): Date {
  return order.proofApprovedAt ?? order.createdAt;
}

function shownMillimes(tiles: string, format: PriceSlotFormat): number | null {
  try {
    return tilesToMillimes(tiles, format);
  } catch {
    return null;
  }
}

/**
 * Recomputes the sync state of one physical menu order from its slots and the current digital
 * menu, and stores it. Returns the new state.
 */
export async function recomputePhysicalMenuSync(
  orderId: string,
  db: Db = prisma,
): Promise<PhysicalMenuSyncState | null> {
  const order = await db.physicalMenuOrder.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      priceFormat: true,
      sectionsIncluded: true,
      itemsIncluded: true,
      createdAt: true,
      proofApprovedAt: true,
      outOfSyncCount: true,
      layoutChanged: true,
      slots: {
        select: {
          itemId: true,
          variantId: true,
          label: true,
          currentTiles: true,
          item: {
            select: {
              id: true,
              sectionId: true,
              name: true,
              priceMillimes: true,
              variants: { select: { id: true }, orderBy: { order: 'asc' } },
            },
          },
          variant: {
            select: { id: true, name: true, nameAr: true, nameEn: true, priceMillimes: true },
          },
        },
      },
    },
  });
  if (!order) return null;

  const format = order.priceFormat;
  const sections = new Set(order.sectionsIncluded);
  let outOfSync = 0;
  let renamed = false;
  const printedKeys: string[] = [];

  for (const slot of order.slots) {
    // A deleted item / variant leaves a slot pointing at nothing → layout changed.
    printedKeys.push(
      slot.itemId ? slotKey(slot.itemId, slot.variantId) : `deleted:${printedKeys.length}`,
    );
    if (!slot.item || (slot.variantId && !slot.variant)) continue;
    const price = slot.variant ? slot.variant.priceMillimes : slot.item.priceMillimes;
    if (shownMillimes(slot.currentTiles, format) !== price) outOfSync += 1;
    const expected = physicalSlotLabel(slot.item.name, slot.variant);
    if (readTranslations(slot.label).fr !== expected.fr) renamed = true;
  }

  // What the printed scope contains today: the printed items still in the included sections, plus
  // items created in those sections since the proof was approved (older ones that are not printed
  // were left out by the owner).
  const printedItemIds = new Set(
    order.slots.map((s) => s.itemId).filter((id): id is string => !!id),
  );
  const currentKeys: string[] = [];
  if (sections.size > 0) {
    const items = await db.menuItem.findMany({
      where: {
        sectionId: { in: [...sections] },
        OR: [{ id: { in: [...printedItemIds] } }, { createdAt: { gt: layoutCutoff(order) } }],
      },
      select: { id: true, variants: { select: { id: true }, orderBy: { order: 'asc' } } },
    });
    for (const item of items) {
      if (item.variants.length === 0) currentKeys.push(slotKey(item.id));
      else for (const v of item.variants) currentKeys.push(slotKey(item.id, v.id));
    }
  } else {
    // No section scope recorded: compare with the printed items as they are now.
    for (const slot of order.slots) {
      if (!slot.item) continue;
      if (slot.item.variants.length === 0) currentKeys.push(slotKey(slot.item.id));
      else for (const v of slot.item.variants) currentKeys.push(slotKey(slot.item.id, v.id));
    }
  }
  const layoutChanged =
    renamed || detectLayoutChange(printedKeys, [...new Set(currentKeys)]).changed;

  if (outOfSync !== order.outOfSyncCount || layoutChanged !== order.layoutChanged) {
    await db.physicalMenuOrder.update({
      where: { id: order.id },
      data: { outOfSyncCount: outOfSync, layoutChanged },
    });
  }
  return {
    id: order.id,
    outOfSyncCount: outOfSync,
    layoutChanged,
    previous: { outOfSyncCount: order.outOfSyncCount, layoutChanged: order.layoutChanged },
  };
}

/**
 * Call after ANY change to prices, items or variants of a venue (single edit, bulk update, CSV /
 * AI import, deletion, rename, move). Pass `db: tx` inside a transaction. Notifications are sent
 * after the work (and never throw); pass `notify: false` to skip them.
 */
export async function markPhysicalMenusOutOfSync(
  change: PhysicalMenuChange,
  options: { db?: Db; notify?: boolean } = {},
): Promise<MarkOutOfSyncResult> {
  const db = options.db ?? prisma;
  const orders = await db.physicalMenuOrder.findMany({
    where: {
      venueId: change.venueId,
      kind: 'menu',
      status: { in: [...PHYSICAL_MENU_SYNC_STATUSES] },
    },
    select: { id: true },
  });
  const states: PhysicalMenuSyncState[] = [];
  for (const order of orders) {
    const state = await recomputePhysicalMenuSync(order.id, db);
    if (state) states.push(state);
  }
  const worse = states.filter(
    (s) =>
      s.outOfSyncCount > s.previous.outOfSyncCount ||
      (s.layoutChanged && !s.previous.layoutChanged),
  );
  const newlyOut = worse.filter(
    (s) => s.previous.outOfSyncCount === 0 && !s.previous.layoutChanged,
  );
  if (options.notify !== false && newlyOut.length > 0) {
    // Fire after the caller's transaction had a chance to commit; failures are only logged.
    setTimeout(() => {
      void notifyOutOfSync(change.venueId, newlyOut).catch((err: unknown) =>
        log().warn({ err }, 'physical menu out-of-sync notification failed'),
      );
    }, 0);
  }
  return { orders: states, affected: worse.length };
}

async function notifyOutOfSync(venueId: string, states: PhysicalMenuSyncState[]): Promise<void> {
  const venue = await prisma.venue.findUnique({ where: { id: venueId }, select: { name: true } });
  if (!venue) return;
  const recipients = await venueRecipients(venueId, ['manager', 'editor']);
  for (const state of states) {
    const count = Math.max(1, state.outOfSyncCount);
    await notifyMany(recipients, 'physical_menu_out_of_sync', {
      titleKey: 'notifications.physicalMenuOutOfSync',
      params: { count, venue: venue.name },
      physicalMenuOrderId: state.id,
      url: `/dashboard/physical-menu/${state.id}/swap-guide`,
    });
  }
}
