/**
 * Swap Guide (spec §8.4): which digit tiles to swap on which slot so the printed menu shows the
 * digital prices again, the running tile count against the spare kit, "mark synced", the
 * printable guide and refill kits.
 */
import { prisma, readTileCounts, type Prisma } from '@ordery/db';
import { renderSwapGuidePdf, renderTileSheetPdf, resolveTileMm } from '@ordery/pdf';
import {
  PHYSICAL_MENU_SYNC_STATUSES,
  TILE_CHARS,
  emptyTileCounts,
  pickTranslation,
  planSwapGuide,
  slotKey,
  suggestRefillKit,
  tilesToMillimes,
  toLocale,
  totalTiles,
  type Locale,
  type PhysicalMenuPrice,
  type PriceSlotFormat,
  type ShippingAddress,
  type TileCounts,
} from '@ordery/shared';
import type { AuthContext } from '../auth/context';
import { audit } from '../audit';
import { ApiError } from '../errors';
import { saveFile } from '../images';
import { createPayment, toPaymentDto } from '../payments';
import { layoutCutoff, recomputePhysicalMenuSync } from '../physical-menu-sync';
import {
  markOrderPaid,
  orderView,
  requireOrder,
  slotNumber,
  type OrderRow,
  type PhysicalMenuOrderView,
} from './orders';
import { physicalMenuPricing, planDiscountPercent, refillPrice } from './pricing';
import { toPdfTemplate } from './templates';

export interface SwapGuideSlotView {
  slotId: string;
  /** Number printed next to the slot on the board. */
  slotNumber: number;
  slotIndex: number;
  itemId: string | null;
  itemName: string;
  variantName: string | null;
  currentTiles: string;
  newTiles: string | null;
  /** Price shown by the tiles on the board. */
  oldMillimes: number;
  newMillimes: number;
  swaps: { position: number; remove: string; add: string }[];
  /** `SLOT_TOO_SMALL` / `SHORT_FORMAT_PRECISION`: cannot be fixed by hand, reprint needed. */
  error: { code: string; message: string } | null;
  lastChangedAt: string | null;
}

export interface SwapGuideView {
  orderId: string;
  venueName: string;
  status: string;
  tracked: boolean;
  format: PriceSlotFormat;
  width: number;
  copies: number;
  slotCount: number;
  /** Only the slots that need work (out of sync or reprint needed). */
  slots: SwapGuideSlotView[];
  outOfSyncCount: number;
  errorCount: number;
  swapCount: number;
  tilesNeeded: TileCounts;
  tilesReleased: TileCounts;
  spareInventory: TileCounts;
  remainingSpares: TileCounts;
  shortfall: TileCounts;
  needsRefill: boolean;
  suggestedRefill: TileCounts;
  refillQuote: PhysicalMenuPrice | null;
  pendingRefill: { id: string; status: string } | null;
  layoutChanged: boolean;
  layoutAdded: string[];
  layoutRemoved: string[];
  lastSyncedAt: string | null;
}

interface LoadedSlot {
  id: string;
  slotIndex: number;
  itemId: string | null;
  variantId: string | null;
  label: unknown;
  currentTiles: string;
  item: { id: string; name: unknown; priceMillimes: number; sectionId: string } | null;
  variant: { id: string; name: string; nameAr: string | null; nameEn: string | null; priceMillimes: number } | null;
}

async function loadSlots(orderId: string): Promise<LoadedSlot[]> {
  return prisma.physicalMenuSlot.findMany({
    where: { physicalMenuOrderId: orderId },
    orderBy: { slotIndex: 'asc' },
    select: {
      id: true,
      slotIndex: true,
      itemId: true,
      variantId: true,
      label: true,
      currentTiles: true,
      item: { select: { id: true, name: true, priceMillimes: true, sectionId: true } },
      variant: { select: { id: true, name: true, nameAr: true, nameEn: true, priceMillimes: true } },
    },
  });
}

const livePrice = (slot: LoadedSlot): number | null => {
  if (!slot.item || (slot.variantId && !slot.variant)) return null;
  return slot.variant ? slot.variant.priceMillimes : slot.item.priceMillimes;
};

function shown(tiles: string, format: PriceSlotFormat): number {
  try {
    return tilesToMillimes(tiles, format);
  } catch {
    return 0;
  }
}

/** Item names added to the printed sections since printing, and printed slots that no longer exist. */
async function layoutDiff(
  order: OrderRow,
  slots: LoadedSlot[],
  locale: Locale,
): Promise<{ added: string[]; removed: string[] }> {
  const removed = slots
    .filter((s) => livePrice(s) === null)
    .map((s) => pickTranslation(s.label, locale));
  const printed = new Set(slots.map((s) => (s.itemId ? slotKey(s.itemId, s.variantId) : '')));
  const printedItems = new Set(slots.map((s) => s.itemId).filter((v): v is string => !!v));
  const added: string[] = [];
  if (order.sectionsIncluded.length > 0) {
    const items = await prisma.menuItem.findMany({
      where: {
        sectionId: { in: order.sectionsIncluded },
        OR: [{ id: { in: [...printedItems] } }, { createdAt: { gt: layoutCutoff(order) } }],
      },
      select: { id: true, name: true, variants: { select: { id: true, name: true } } },
      orderBy: [{ order: 'asc' }],
    });
    for (const item of items) {
      const keys = item.variants.length === 0 ? [slotKey(item.id)] : item.variants.map((v) => slotKey(item.id, v.id));
      const missing = keys.some((k) => !printed.has(k));
      if (missing) added.push(pickTranslation(item.name, locale));
    }
  }
  return { added: [...new Set(added)], removed };
}

/** Builds the Swap Guide of a physical menu from its slots and the live digital prices. */
export async function buildSwapGuide(order: OrderRow, locale: Locale): Promise<SwapGuideView> {
  if (order.kind !== 'menu') throw new ApiError('BAD_REQUEST', 'A refill kit has no Swap Guide');
  const slots = await loadSlots(order.id);
  const format = order.priceFormat;
  const copies = Math.max(1, order.quantity);
  const inventory = order.spareInventory ? readTileCounts(order.spareInventory) : emptyTileCounts();
  const live = slots.filter((s) => livePrice(s) !== null);
  const plan = planSwapGuide(
    live.map((s) => ({ slotId: s.id, currentTiles: s.currentTiles, newMillimes: livePrice(s) as number, copies })),
    format,
    order.slotWidth,
    inventory,
  );
  const changes = await prisma.priceChange.findMany({
    where: {
      OR: [
        { itemId: { in: live.filter((s) => !s.variantId).map((s) => s.itemId as string) } },
        { variantId: { in: live.map((s) => s.variantId).filter((v): v is string => !!v) } },
      ],
    },
    orderBy: { changedAt: 'desc' },
    select: { itemId: true, variantId: true, changedAt: true },
  });
  const lastChange = new Map<string, Date>();
  for (const c of changes) {
    const key = c.variantId ?? c.itemId ?? '';
    if (!lastChange.has(key)) lastChange.set(key, c.changedAt);
  }
  const byId = new Map(live.map((s) => [s.id, s]));
  const views: SwapGuideSlotView[] = [];
  let swapCount = 0;
  for (const result of plan.slots) {
    const slot = byId.get(result.slot.slotId) as LoadedSlot;
    const needsWork = !result.ok || result.diff.changed;
    if (!needsWork) continue;
    const itemName = slot.item ? pickTranslation(slot.item.name, locale) : pickTranslation(slot.label, locale);
    const variantName = slot.variant
      ? (locale === 'ar' ? slot.variant.nameAr : locale === 'en' ? slot.variant.nameEn : null) ?? slot.variant.name
      : null;
    if (result.ok) swapCount += result.diff.swaps.length;
    views.push({
      slotId: slot.id,
      slotNumber: slotNumber(slot),
      slotIndex: slot.slotIndex,
      itemId: slot.itemId,
      itemName,
      variantName,
      currentTiles: slot.currentTiles,
      newTiles: result.ok ? result.diff.newTiles : null,
      oldMillimes: shown(slot.currentTiles, format),
      newMillimes: result.slot.newMillimes,
      swaps: result.ok ? result.diff.swaps.map((s) => ({ ...s })) : [],
      error: result.ok ? null : { code: result.code, message: result.message },
      lastChangedAt: lastChange.get(slot.variantId ?? slot.itemId ?? '')?.toISOString() ?? null,
    });
  }
  const pricing = await physicalMenuPricing();
  const suggestedRefill = suggestRefillKit(plan.shortfall, pricing.spareKit);
  const refillTiles = totalTiles(suggestedRefill);
  const refillQuote =
    refillTiles > 0 ? refillPrice(refillTiles, pricing, await planDiscountPercent(order.venue.businessId)) : null;
  const pendingRefill = await prisma.physicalMenuOrder.findFirst({
    where: { parentOrderId: order.id, kind: 'refill_kit', status: { notIn: ['delivered', 'cancelled'] } },
    orderBy: { createdAt: 'desc' },
    select: { id: true, status: true },
  });
  const layout = await layoutDiff(order, slots, locale);
  return {
    orderId: order.id,
    venueName: order.venue.name,
    status: order.status,
    tracked: PHYSICAL_MENU_SYNC_STATUSES.includes(order.status),
    format,
    width: order.slotWidth,
    copies,
    slotCount: slots.length,
    slots: views,
    outOfSyncCount: plan.outOfSyncCount,
    errorCount: plan.errorCount,
    swapCount,
    tilesNeeded: plan.tilesNeeded,
    tilesReleased: plan.tilesReleased,
    spareInventory: inventory,
    remainingSpares: plan.remainingSpares,
    shortfall: plan.shortfall,
    needsRefill: plan.needsRefill,
    suggestedRefill,
    refillQuote,
    pendingRefill,
    layoutChanged: order.layoutChanged || layout.added.length > 0 || layout.removed.length > 0,
    layoutAdded: layout.added,
    layoutRemoved: layout.removed,
    lastSyncedAt: order.lastSyncedAt?.toISOString() ?? null,
  };
}

export async function swapGuideFor(auth: AuthContext, id: string, locale: Locale): Promise<SwapGuideView> {
  const order = await requireOrder(auth, id, 'physical_menu:swap_guide');
  return buildSwapGuide(order, locale);
}

export interface MarkSyncedResult {
  synced: number;
  /** Slots that could not be synced by hand (reprint needed). */
  skipped: number;
  /** Tiles that were missing from the spare kit for these swaps (the owner found others). */
  shortfall: TileCounts;
  guide: SwapGuideView;
}

/**
 * "I updated the physical menu": the selected out-of-sync slots (all when `slotIds` is omitted)
 * now hold the new tiles; removed tiles go back to the spare kit and added ones leave it.
 */
export async function markSynced(
  auth: AuthContext,
  id: string,
  slotIds: string[] | undefined,
  at: Date,
  locale: Locale,
): Promise<MarkSyncedResult> {
  const order = await requireOrder(auth, id, 'physical_menu:mark_synced');
  if (order.kind !== 'menu' || !PHYSICAL_MENU_SYNC_STATUSES.includes(order.status)) {
    throw new ApiError('INVALID_TRANSITION', 'This physical menu is not printed yet', {
      details: { status: order.status },
    });
  }
  const wanted = slotIds ? new Set(slotIds) : null;
  const slots = (await loadSlots(id)).filter((s) => livePrice(s) !== null && (!wanted || wanted.has(s.id)));
  if (wanted && slots.length !== wanted.size) {
    throw new ApiError('VALIDATION_ERROR', 'Unknown slot', { details: { fieldErrors: { slotIds: ['unknown_slot'] } } });
  }
  const copies = Math.max(1, order.quantity);
  const inventory = order.spareInventory ? readTileCounts(order.spareInventory) : emptyTileCounts();
  const plan = planSwapGuide(
    slots.map((s) => ({ slotId: s.id, currentTiles: s.currentTiles, newMillimes: livePrice(s) as number, copies })),
    order.priceFormat,
    order.slotWidth,
    inventory,
  );
  const updates = plan.slots.flatMap((r) => (r.ok && r.diff.changed ? [{ id: r.slot.slotId, tiles: r.diff.newTiles }] : []));
  await prisma.$transaction(async (tx) => {
    for (const u of updates) {
      await tx.physicalMenuSlot.update({ where: { id: u.id }, data: { currentTiles: u.tiles, syncedAt: at } });
    }
    if (updates.length > 0) {
      await tx.physicalMenuOrder.update({
        where: { id },
        data: {
          spareInventory: plan.remainingSpares as unknown as Prisma.InputJsonValue,
          lastSyncedAt: at,
        },
      });
    }
  });
  await recomputePhysicalMenuSync(id);
  await audit(auth, 'physical_menu.mark_synced', 'physical_menu_order', id, {
    slots: updates.length,
    tilesUsed: plan.tilesNeeded,
    tilesReturned: plan.tilesReleased,
  });
  const fresh = await requireOrder(auth, id, 'physical_menu:mark_synced');
  return {
    synced: updates.length,
    skipped: plan.errorCount,
    shortfall: plan.shortfall,
    guide: await buildSwapGuide(fresh, locale),
  };
}

/** Printable one-page Swap Guide for the staff. */
export async function swapGuidePdf(auth: AuthContext, id: string, locale: Locale): Promise<Buffer> {
  const order = await requireOrder(auth, id, 'physical_menu:swap_guide');
  if (order.kind !== 'menu') throw new ApiError('BAD_REQUEST', 'A refill kit has no Swap Guide');
  const slots = (await loadSlots(id)).filter((s) => livePrice(s) !== null);
  const template = order.template ? toPdfTemplate(order.template) : null;
  return renderSwapGuidePdf({
    venueName: order.venue.name,
    menuLabel: [template?.name, order.size === 'custom' ? null : order.size, `#${order.id.slice(-6).toUpperCase()}`]
      .filter(Boolean)
      .join(' — '),
    locale,
    priceFormat: order.priceFormat,
    slotWidth: order.slotWidth,
    slots: slots.map((s) => ({
      slotIndex: slotNumber(s),
      itemName: s.item ? pickTranslation(s.item.name, locale) : pickTranslation(s.label, locale),
      variantLabel: s.variant
        ? (locale === 'ar' ? s.variant.nameAr : locale === 'en' ? s.variant.nameEn : null) ?? s.variant.name
        : null,
      currentTiles: s.currentTiles,
      newMillimes: livePrice(s) as number,
      copies: Math.max(1, order.quantity),
    })),
    spareInventory: order.spareInventory ? readTileCounts(order.spareInventory) : emptyTileCounts(),
    fontPair: order.fontPair as 'cairo_inter',
    colorTheme: order.colorTheme,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Refill kits
// ─────────────────────────────────────────────────────────────────────────────

function cleanTiles(input: Partial<Record<string, number>> | undefined): TileCounts {
  const out = emptyTileCounts();
  if (!input) return out;
  for (const ch of TILE_CHARS) out[ch] = Math.max(0, Math.floor(input[ch] ?? 0));
  return out;
}

export interface RefillResult {
  order: PhysicalMenuOrderView;
  payment: ReturnType<typeof toPaymentDto>;
}

/**
 * Orders a refill kit of digit tiles for a printed menu: the suggested refill (shortfall + a
 * fresh spare set) unless `tiles` is given. Priced from the config; the tile sheet is generated
 * at once; shipping defaults to the menu's address. Cash on delivery confirms it immediately.
 */
export async function orderRefillKit(
  auth: AuthContext,
  id: string,
  input: {
    tiles?: Partial<Record<string, number>>;
    shippingAddress?: ShippingAddress;
    paymentMethod: 'cash' | 'konnect';
  },
  at: Date,
  locale: Locale,
): Promise<RefillResult> {
  const parent = await requireOrder(auth, id, 'physical_menu:pay');
  if (parent.kind !== 'menu' || !PHYSICAL_MENU_SYNC_STATUSES.includes(parent.status)) {
    throw new ApiError('INVALID_TRANSITION', 'Refill kits are for printed menus', { details: { status: parent.status } });
  }
  let tiles = cleanTiles(input.tiles);
  if (totalTiles(tiles) === 0) tiles = (await buildSwapGuide(parent, locale)).suggestedRefill;
  const count = totalTiles(tiles);
  if (count === 0) {
    throw new ApiError('VALIDATION_ERROR', 'Choose the tiles to order', {
      details: { fieldErrors: { tiles: ['empty_refill'] } },
    });
  }
  if (count > 2000) {
    throw new ApiError('VALIDATION_ERROR', 'Too many tiles for a refill kit', { details: { fieldErrors: { tiles: ['too_many'] } } });
  }
  const address = input.shippingAddress ?? (parent.shippingAddress as ShippingAddress | null);
  if (!address) {
    throw new ApiError('VALIDATION_ERROR', 'A shipping address is required', {
      details: { fieldErrors: { shippingAddress: ['required'] } },
    });
  }
  const pricing = await physicalMenuPricing();
  const price = refillPrice(count, pricing, await planDiscountPercent(parent.venue.businessId));
  const kit = {
    format: parent.priceFormat,
    width: parent.slotWidth,
    needed: tiles,
    spares: emptyTileCounts(),
    total: tiles,
    slotCount: 0,
    totalTiles: count,
  };
  const refill = await prisma.physicalMenuOrder.create({
    data: {
      kind: 'refill_kit',
      parentOrderId: parent.id,
      venueId: parent.venueId,
      templateId: parent.templateId,
      size: parent.size,
      material: parent.material,
      colorTheme: parent.colorTheme,
      fontPair: parent.fontPair,
      logoPlacement: parent.logoPlacement,
      quantity: 1,
      language: parent.language,
      priceFormat: parent.priceFormat,
      slotWidth: parent.slotWidth,
      sectionsIncluded: [],
      itemsIncluded: [],
      digitKit: kit as unknown as Prisma.InputJsonValue,
      priceMillimes: price.totalMillimes,
      priceBreakdown: price as unknown as Prisma.InputJsonValue,
      shippingAddress: address as unknown as Prisma.InputJsonValue,
      paymentMethod: input.paymentMethod,
      paymentStatus: 'pending',
      status: 'approved',
      createdAt: at,
    },
  });
  if (parent.template) {
    const pdf = await renderTileSheetPdf({
      tileMm: resolveTileMm(toPdfTemplate(parent.template)),
      counts: tiles,
      venueName: parent.venue.name,
      fontPair: parent.fontPair as 'cairo_inter',
      colorTheme: parent.colorTheme,
    });
    const url = await saveFile(pdf, { folder: 'physical-menu', extension: 'pdf', contentType: 'application/pdf', name: 'refill-tiles' });
    await prisma.physicalMenuOrder.update({ where: { id: refill.id }, data: { tileSheetPdfUrl: url } });
  }
  await audit(auth, 'physical_menu.refill', 'physical_menu_order', refill.id, {
    status: { from: null, to: 'approved' },
    parentOrderId: parent.id,
    tiles: count,
  });
  const payment = await createPayment({
    purpose: 'physical_menu',
    refId: refill.id,
    amountMillimes: price.totalMillimes,
    provider: input.paymentMethod,
    userId: auth.user?.id ?? null,
    businessId: parent.venue.businessId,
    meta: { kind: 'refill_kit', parentOrderId: parent.id },
  });
  if (input.paymentMethod === 'cash') {
    await markOrderPaid(refill.id, at, { paymentStatus: 'pending', actor: auth });
  }
  return { order: await orderView(refill.id), payment: toPaymentDto(payment) };
}

/** Delivered refill kit → its tiles join the spare kit of the menu it refills (idempotent per call site). */
export async function creditRefillTiles(refillId: string): Promise<void> {
  const refill = await prisma.physicalMenuOrder.findUnique({ where: { id: refillId } });
  if (!refill || refill.kind !== 'refill_kit' || !refill.parentOrderId) return;
  const parent = await prisma.physicalMenuOrder.findUnique({ where: { id: refill.parentOrderId } });
  if (!parent) return;
  const add = readTileCounts((refill.digitKit as { total?: unknown } | null)?.total ?? null);
  const current = parent.spareInventory ? readTileCounts(parent.spareInventory) : emptyTileCounts();
  const next = emptyTileCounts();
  for (const ch of TILE_CHARS) next[ch] = current[ch] + add[ch];
  await prisma.physicalMenuOrder.update({
    where: { id: parent.id },
    data: { spareInventory: next as unknown as Prisma.InputJsonValue },
  });
}

export const localeOf = (value: string | null | undefined): Locale => toLocale(value);
