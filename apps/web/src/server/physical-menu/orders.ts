/**
 * Physical menu orders (spec §8.3): quote → draft → proof (PDFs + slots) → approve → pay →
 * production / shipping / delivery. The Swap Guide lives in `./swap.ts`.
 */
import {
  prisma,
  readTileCounts,
  readTranslations,
  type Payment,
  type PhysicalMenuOrder,
  type PhysicalMenuSlot,
  type PhysicalMenuStatus,
  type PhysicalMenuTemplate,
  type Prisma,
} from '@ordery/db';
import { renderPhysicalMenuPdf, renderTileSheetPdf, resolveTileMm, type MenuPdfSection } from '@ordery/pdf';
import {
  PHYSICAL_MENU_SYNC_STATUSES,
  canUseShortFormat,
  computeDigitKit,
  parseTileCounts,
  priceToTiles,
  type DigitKit,
  type PhysicalMenuCreateInput,
  type PhysicalMenuLanguage,
  type PhysicalMenuPrice,
  type PhysicalMenuQuoteInput,
  type PriceSlotFormat,
  type ShippingAddress,
  type TileCounts,
} from '@ordery/shared';
import type { AuthContext } from '../auth/context';
import { audit } from '../audit';
import { ApiError } from '../errors';
import { saveFile } from '../images';
import { log } from '../logger';
import { closeOpenPayments, createPayment, toPaymentDto } from '../payments';
import { recomputePhysicalMenuSync } from '../physical-menu-sync';
import { requireVenueAccess, requireVenueAccessVia } from '../rbac';
import { getStorage, keyFromUrl } from '../storage';
import type { Action } from '@ordery/shared';
import {
  logoForPdf,
  measureFit,
  menuPdfInput,
  pdfSections,
  qrInputFor,
  resolveContent,
  slotWidthFor,
  type FitInfo,
  type ResolvedContent,
  type VenueForPdf,
} from './content';
import { notifyStatus } from './notify';
import { menuPrice, physicalMenuPricing, planDiscountPercent } from './pricing';
import { assertTemplateOptions, loadTemplate, toPdfTemplate } from './templates';

export type Db = Prisma.TransactionClient | typeof prisma;

const VENUE_PDF_SELECT = { id: true, name: true, logo: true, qrToken: true, themeColor: true } as const;

// ─────────────────────────────────────────────────────────────────────────────
// DTO
// ─────────────────────────────────────────────────────────────────────────────

export type OrderRow = PhysicalMenuOrder & {
  template: PhysicalMenuTemplate | null;
  venue: { id: string; name: string; slug: string; businessId: string };
  _count?: { slots: number };
};

export const ORDER_INCLUDE = {
  template: true,
  venue: { select: { id: true, name: true, slug: true, businessId: true } },
  _count: { select: { slots: true } },
} as const;

export interface TimelineStep {
  status: PhysicalMenuStatus;
  reached: boolean;
  at: string | null;
}

export interface PhysicalMenuOrderView {
  id: string;
  kind: 'menu' | 'refill_kit';
  parentOrderId: string | null;
  venueId: string;
  venueName: string;
  venueSlug: string;
  template: { id: string; code: string; name: string; format: string } | null;
  size: string;
  customSizeMm: { width: number; height: number } | null;
  material: string;
  colorTheme: string | null;
  logoPlacement: string;
  fontPair: string;
  quantity: number;
  menuId: string | null;
  sectionsIncluded: string[];
  itemsIncluded: string[];
  language: PhysicalMenuLanguage;
  priceFormat: PriceSlotFormat;
  slotWidth: number;
  headroom: boolean;
  slotCount: number;
  digitKit: DigitKit | null;
  spareInventory: TileCounts | null;
  hasMenuPdf: boolean;
  hasTileSheetPdf: boolean;
  menuPdfUrl: string | null;
  tileSheetPdfUrl: string | null;
  proofApprovedAt: string | null;
  priceMillimes: number;
  priceBreakdown: PhysicalMenuPrice | null;
  shippingAddress: ShippingAddress | null;
  paymentMethod: 'cash' | 'konnect' | null;
  paymentStatus: string | null;
  paymentId: string | null;
  paymentUrl: string | null;
  status: PhysicalMenuStatus;
  trackingNote: string | null;
  outOfSyncCount: number;
  layoutChanged: boolean;
  tracked: boolean;
  lastSyncedAt: string | null;
  paidAt: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  createdAt: string;
  updatedAt: string;
}

const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);

function readKit(json: unknown): DigitKit | null {
  if (typeof json !== 'object' || json === null) return null;
  const rec = json as Record<string, unknown>;
  if (typeof rec.width !== 'number') return null;
  return {
    format: rec.format === 'short' ? 'short' : 'full',
    width: rec.width,
    needed: parseTileCounts(rec.needed),
    spares: parseTileCounts(rec.spares),
    total: parseTileCounts(rec.total),
    slotCount: typeof rec.slotCount === 'number' ? rec.slotCount : 0,
    totalTiles: typeof rec.totalTiles === 'number' ? rec.totalTiles : 0,
  };
}

function readPrice(json: unknown): PhysicalMenuPrice | null {
  if (typeof json !== 'object' || json === null) return null;
  const rec = json as Record<string, unknown>;
  return typeof rec.totalMillimes === 'number' ? (rec as unknown as PhysicalMenuPrice) : null;
}

function readSize(json: unknown): { width: number; height: number } | null {
  if (typeof json !== 'object' || json === null) return null;
  const rec = json as Record<string, unknown>;
  return typeof rec.width === 'number' && typeof rec.height === 'number'
    ? { width: rec.width, height: rec.height }
    : null;
}

export function toOrderView(order: OrderRow, payment?: Payment | null): PhysicalMenuOrderView {
  const base = `/api/v1/biz/physical-menu/${order.id}`;
  const hasMenu = order.kind === 'menu' && (order._count?.slots ?? 0) > 0;
  return {
    id: order.id,
    kind: order.kind,
    parentOrderId: order.parentOrderId,
    venueId: order.venueId,
    venueName: order.venue.name,
    venueSlug: order.venue.slug,
    template: order.template
      ? {
          id: order.template.id,
          code: order.template.code,
          name: order.template.name,
          format: order.template.format,
        }
      : null,
    size: order.size,
    customSizeMm: readSize(order.customSizeMm),
    material: order.material,
    colorTheme: order.colorTheme,
    logoPlacement: order.logoPlacement,
    fontPair: order.fontPair,
    quantity: order.quantity,
    menuId: order.menuId,
    sectionsIncluded: order.sectionsIncluded,
    itemsIncluded: order.itemsIncluded,
    language: order.language,
    priceFormat: order.priceFormat,
    slotWidth: order.slotWidth,
    headroom: order.headroom,
    slotCount: order._count?.slots ?? 0,
    digitKit: readKit(order.digitKit),
    spareInventory: order.spareInventory ? readTileCounts(order.spareInventory) : null,
    hasMenuPdf: hasMenu,
    hasTileSheetPdf: order.digitKit !== null,
    menuPdfUrl: hasMenu ? `${base}/menu.pdf` : null,
    tileSheetPdfUrl: order.digitKit !== null && (order.kind === 'refill_kit' || hasMenu) ? `${base}/tiles.pdf` : null,
    proofApprovedAt: iso(order.proofApprovedAt),
    priceMillimes: order.priceMillimes,
    priceBreakdown: readPrice(order.priceBreakdown),
    shippingAddress: (order.shippingAddress as ShippingAddress | null) ?? null,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    paymentId: payment?.id ?? null,
    paymentUrl: payment ? (toPaymentDto(payment).paymentUrl ?? null) : null,
    status: order.status,
    trackingNote: order.trackingNote,
    outOfSyncCount: order.outOfSyncCount,
    layoutChanged: order.layoutChanged,
    tracked: order.kind === 'menu' && PHYSICAL_MENU_SYNC_STATUSES.includes(order.status),
    lastSyncedAt: iso(order.lastSyncedAt),
    paidAt: iso(order.paidAt),
    shippedAt: iso(order.shippedAt),
    deliveredAt: iso(order.deliveredAt),
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
  };
}

const TIMELINE: PhysicalMenuStatus[] = [
  'draft',
  'proof_ready',
  'approved',
  'paid',
  'in_production',
  'shipped',
  'delivered',
];

/** Status timeline for the tracking view (dates from the order and its status audit trail). */
export async function orderTimeline(order: PhysicalMenuOrder): Promise<TimelineStep[]> {
  const logs = await prisma.auditLog.findMany({
    where: { entity: 'physical_menu_order', entityId: order.id },
    orderBy: { createdAt: 'asc' },
    select: { diff: true, createdAt: true },
  });
  const reachedAt = new Map<string, Date>();
  for (const row of logs) {
    const to = (row.diff as { status?: { to?: string } } | null)?.status?.to;
    if (to) reachedAt.set(to, row.createdAt);
  }
  const known: Partial<Record<PhysicalMenuStatus, Date | null>> = {
    draft: order.createdAt,
    approved: order.proofApprovedAt,
    paid: order.paidAt,
    shipped: order.shippedAt,
    delivered: order.deliveredAt,
  };
  const steps = order.kind === 'refill_kit' ? TIMELINE.filter((s) => s !== 'proof_ready') : TIMELINE;
  const currentIndex = steps.indexOf(order.status);
  return steps.map((status, i) => {
    const at = known[status] ?? reachedAt.get(status) ?? null;
    const reached = order.status !== 'cancelled' ? i <= currentIndex : at !== null;
    return { status, reached, at: reached && at ? at.toISOString() : null };
  });
}

export async function latestPayment(orderId: string): Promise<Payment | null> {
  return prisma.payment.findFirst({
    where: { purpose: 'physical_menu', refId: orderId },
    orderBy: { createdAt: 'desc' },
  });
}

export async function loadOrderRow(id: string, db: Db = prisma): Promise<OrderRow | null> {
  return db.physicalMenuOrder.findUnique({ where: { id }, include: ORDER_INCLUDE });
}

/** Loads an order the caller may act on (404 for strangers, 403 for roles lacking `action`). */
export async function requireOrder(auth: AuthContext, id: string, action: Action): Promise<OrderRow> {
  let row: OrderRow | null = null;
  await requireVenueAccessVia(auth, action, async () => {
    row = await loadOrderRow(id);
    return row?.venueId ?? null;
  });
  if (!row) throw new ApiError('NOT_FOUND', 'Physical menu order not found');
  return row;
}

export async function orderView(id: string): Promise<PhysicalMenuOrderView> {
  const row = await loadOrderRow(id);
  if (!row) throw new ApiError('NOT_FOUND', 'Physical menu order not found');
  return toOrderView(row, await latestPayment(id));
}

// ─────────────────────────────────────────────────────────────────────────────
// Quote
// ─────────────────────────────────────────────────────────────────────────────

type MenuConfig = Omit<PhysicalMenuQuoteInput, 'venueId'> &
  Partial<Pick<PhysicalMenuCreateInput, 'colorTheme' | 'logoPlacement' | 'fontPair'>>;

export interface QuoteResult {
  itemCount: number;
  sectionCount: number;
  capacity: number;
  fits: boolean;
  sheets: number;
  shortFormatPossible: boolean;
  slotWidth: number;
  copies: number;
  digitKit: DigitKit;
  discountPercent: number;
  price: PhysicalMenuPrice;
}

interface Prepared {
  template: PhysicalMenuTemplate;
  content: ResolvedContent;
  venue: VenueForPdf;
  slotWidth: number;
  kit: DigitKit;
  fit: FitInfo;
  quote: QuoteResult;
  sections: MenuPdfSection[];
}

async function prepare(venueId: string, businessId: string, config: MenuConfig): Promise<Prepared> {
  const template = await loadTemplate(config.templateId, { activeOnly: true });
  assertTemplateOptions(template, config.size, config.material);
  const [content, venue, pricing, discountPercent] = await Promise.all([
    resolveContent(venueId, config),
    prisma.venue.findUniqueOrThrow({ where: { id: venueId }, select: VENUE_PDF_SELECT }),
    physicalMenuPricing(),
    planDiscountPercent(businessId),
  ]);
  const prices = content.slots.map((s) => s.priceMillimes);
  const slotWidth = slotWidthFor(prices, config.priceFormat, config.headroom);
  const kit = computeDigitKit(prices, config.priceFormat, pricing.spareKit, {
    width: slotWidth,
    copies: config.quantity,
  });
  const sections = pdfSections(content);
  const qr = await qrInputFor(template, venue, config.quantity);
  const fit = measureFit(
    menuPdfInput({
      template,
      size: config.size,
      customSizeMm: config.customSizeMm,
      venue,
      sections,
      language: config.language,
      priceFormat: config.priceFormat,
      slotWidth,
      fontPair: config.fontPair,
      colorTheme: config.colorTheme,
      logoPlacement: config.logoPlacement,
      qr,
    }),
    content.slots.length,
  );
  const price = menuPrice({
    template,
    size: config.size,
    customSizeMm: config.customSizeMm ?? null,
    material: config.material,
    quantity: config.quantity,
    tileCount: kit.totalTiles,
    discountPercent,
    pricing,
  });
  return {
    template,
    content,
    venue,
    slotWidth,
    kit,
    fit,
    sections,
    quote: {
      itemCount: content.slots.length,
      sectionCount: sections.length,
      capacity: fit.capacity,
      fits: fit.fits,
      sheets: fit.sheets,
      shortFormatPossible: canUseShortFormat(prices),
      slotWidth,
      copies: config.quantity,
      digitKit: kit,
      discountPercent,
      price,
    },
  };
}

export async function quotePhysicalMenu(
  auth: AuthContext,
  input: PhysicalMenuQuoteInput & Partial<Pick<PhysicalMenuCreateInput, 'colorTheme' | 'logoPlacement' | 'fontPair'>>,
): Promise<QuoteResult> {
  const venue = await requireVenueAccess(auth, input.venueId, 'physical_menu:order');
  return (await prepare(venue.id, venue.businessId, input)).quote;
}

// ─────────────────────────────────────────────────────────────────────────────
// Draft
// ─────────────────────────────────────────────────────────────────────────────

function configData(config: MenuConfig, prepared: Prepared, venueTheme: string | null) {
  return {
    templateId: prepared.template.id,
    size: config.size,
    customSizeMm:
      config.size === 'custom' && config.customSizeMm
        ? (config.customSizeMm as Prisma.InputJsonValue)
        : undefined,
    material: config.material,
    colorTheme: config.colorTheme ?? venueTheme,
    logoPlacement: config.logoPlacement ?? 'top_center',
    fontPair: config.fontPair ?? 'cairo_inter',
    quantity: config.quantity,
    menuId: prepared.content.menuId,
    sectionsIncluded: prepared.content.sectionIds,
    itemsIncluded: prepared.content.itemIds,
    language: config.language,
    priceFormat: config.priceFormat,
    slotWidth: prepared.slotWidth,
    headroom: config.headroom,
    digitKit: prepared.kit as unknown as Prisma.InputJsonValue,
    priceMillimes: prepared.quote.price.totalMillimes,
    priceBreakdown: prepared.quote.price as unknown as Prisma.InputJsonValue,
  };
}

function assertFits(prepared: Prepared): void {
  if (!prepared.fit.fits) {
    throw new ApiError('VALIDATION_ERROR', 'Too many items for this template and size', {
      details: {
        reason: 'too_many_items',
        itemCount: prepared.fit.itemCount,
        capacity: prepared.fit.capacity,
        fieldErrors: { itemsIncluded: ['too_many_items'] },
      },
    });
  }
}

export async function createDraft(
  auth: AuthContext,
  input: PhysicalMenuCreateInput,
): Promise<PhysicalMenuOrderView> {
  const venue = await requireVenueAccess(auth, input.venueId, 'physical_menu:order');
  const prepared = await prepare(venue.id, venue.businessId, input);
  assertFits(prepared);
  const order = await prisma.physicalMenuOrder.create({
    data: {
      kind: 'menu',
      venueId: venue.id,
      status: 'draft',
      ...configData(input, prepared, prepared.venue.themeColor),
    },
  });
  await audit(auth, 'physical_menu.create', 'physical_menu_order', order.id, {
    status: { from: null, to: 'draft' },
    template: prepared.template.code,
    size: input.size,
    quantity: input.quantity,
  });
  return orderView(order.id);
}

/** Changes a draft / proof (back to draft: the proof must be generated again). */
export async function updateDraft(
  auth: AuthContext,
  id: string,
  input: Omit<PhysicalMenuCreateInput, 'venueId'>,
): Promise<PhysicalMenuOrderView> {
  const order = await requireOrder(auth, id, 'physical_menu:order');
  if (order.kind !== 'menu' || !['draft', 'proof_ready'].includes(order.status)) {
    throw new ApiError('INVALID_TRANSITION', 'Only a draft can be changed', {
      details: { status: order.status },
    });
  }
  const prepared = await prepare(order.venueId, order.venue.businessId, input);
  assertFits(prepared);
  await prisma.$transaction(async (tx) => {
    await tx.physicalMenuSlot.deleteMany({ where: { physicalMenuOrderId: order.id } });
    await tx.physicalMenuOrder.update({
      where: { id: order.id },
      data: {
        ...configData(input, prepared, prepared.venue.themeColor),
        customSizeMm:
          input.size === 'custom' && input.customSizeMm
            ? (input.customSizeMm as Prisma.InputJsonValue)
            : (null as unknown as Prisma.InputJsonValue),
        status: 'draft',
        pdfUrl: null,
        tileSheetPdfUrl: null,
        digitSlots: [],
        spareInventory: undefined,
      },
    });
  });
  if (order.status !== 'draft') {
    await audit(auth, 'physical_menu.update', 'physical_menu_order', order.id, {
      status: { from: order.status, to: 'draft' },
    });
  }
  return orderView(order.id);
}

export async function cancelOrder(auth: AuthContext, id: string): Promise<PhysicalMenuOrderView> {
  const order = await requireOrder(auth, id, 'physical_menu:order');
  if (!['draft', 'proof_ready', 'approved'].includes(order.status)) {
    throw new ApiError('INVALID_TRANSITION', 'A paid order can only be cancelled by Ordery support', {
      details: { status: order.status },
    });
  }
  await prisma.physicalMenuOrder.update({ where: { id }, data: { status: 'cancelled' } });
  await prisma.payment.updateMany({
    where: { purpose: 'physical_menu', refId: id, status: 'pending' },
    data: { status: 'cancelled' },
  });
  await audit(auth, 'physical_menu.cancel', 'physical_menu_order', id, {
    status: { from: order.status, to: 'cancelled' },
  });
  return orderView(id);
}

// ─────────────────────────────────────────────────────────────────────────────
// Proof: slots + PDFs
// ─────────────────────────────────────────────────────────────────────────────

/** Display number of a slot (printed next to it and used by the Swap Guide). */
export const slotNumber = (slot: Pick<PhysicalMenuSlot, 'slotIndex'>): number => slot.slotIndex + 1;

/**
 * PDF sections rebuilt from the order's slots (what was approved), grouped by section and item
 * in menu order. Slots whose item was deleted keep their printed label.
 */
async function sectionsFromSlots(orderId: string): Promise<MenuPdfSection[]> {
  const slots = await prisma.physicalMenuSlot.findMany({
    where: { physicalMenuOrderId: orderId },
    orderBy: { slotIndex: 'asc' },
    include: {
      item: {
        select: {
          id: true,
          name: true,
          description: true,
          order: true,
          section: { select: { id: true, name: true, order: true } },
        },
      },
      variant: { select: { id: true, name: true, nameAr: true, nameEn: true } },
    },
  });
  interface Group {
    key: string;
    order: number;
    name: MenuPdfSection['name'];
    items: Map<string, MenuPdfSection['items'][number]>;
  }
  const groups = new Map<string, Group>();
  const orphans: MenuPdfSection['items'] = [];
  for (const slot of slots) {
    const number = slotNumber(slot);
    if (!slot.item) {
      const label = readTranslations(slot.label);
      orphans.push({ name: { fr: label.fr, ar: label.ar, en: label.en }, slots: [{ slotIndex: number }] });
      continue;
    }
    const section = slot.item.section;
    let group = groups.get(section.id);
    if (!group) {
      const n = readTranslations(section.name);
      group = { key: section.id, order: section.order, name: { fr: n.fr, ar: n.ar, en: n.en }, items: new Map() };
      groups.set(section.id, group);
    }
    let item = group.items.get(slot.item.id);
    if (!item) {
      const n = readTranslations(slot.item.name);
      const d = slot.item.description ? readTranslations(slot.item.description) : null;
      item = {
        name: { fr: n.fr, ar: n.ar, en: n.en },
        description: d ? { fr: d.fr, ar: d.ar, en: d.en } : null,
        slots: [],
      };
      group.items.set(slot.item.id, item);
    }
    const variantLabel = slot.variant
      ? { fr: slot.variant.name, ar: slot.variant.nameAr, en: slot.variant.nameEn }
      : null;
    item.slots = [...(item.slots ?? []), variantLabel ? { label: variantLabel, slotIndex: number } : { slotIndex: number }];
  }
  const out: MenuPdfSection[] = [...groups.values()]
    .sort((a, b) => a.order - b.order)
    .map((g) => ({ name: g.name, items: [...g.items.values()] }));
  if (orphans.length > 0) out.push({ name: { fr: '—', ar: '—', en: '—' }, items: orphans });
  return out;
}

async function renderMenuFor(order: OrderRow): Promise<Buffer> {
  if (!order.template) throw new ApiError('NOT_FOUND', 'This order has no menu file');
  const venue = await prisma.venue.findUniqueOrThrow({ where: { id: order.venueId }, select: VENUE_PDF_SELECT });
  const [sections, qr, logo] = await Promise.all([
    sectionsFromSlots(order.id),
    qrInputFor(order.template, venue, order.quantity),
    order.logoPlacement === 'none' ? Promise.resolve(null) : logoForPdf(venue.logo),
  ]);
  if (sections.length === 0) throw new ApiError('CONFLICT', 'Generate the proof first');
  return renderPhysicalMenuPdf(
    menuPdfInput({
      template: order.template,
      size: order.size,
      customSizeMm: order.customSizeMm,
      venue,
      sections,
      language: order.language,
      priceFormat: order.priceFormat,
      slotWidth: order.slotWidth,
      fontPair: order.fontPair,
      colorTheme: order.colorTheme,
      logoPlacement: order.logoPlacement,
      qr,
      logo,
    }),
  );
}

async function renderTilesFor(order: OrderRow): Promise<Buffer> {
  const kit = readKit(order.digitKit);
  if (!kit) throw new ApiError('CONFLICT', 'This order has no digit kit yet');
  const template = order.template ?? (await parentTemplate(order));
  return renderTileSheetPdf({
    tileMm: template ? resolveTileMm(toPdfTemplate(template)) : { width: 14, height: 20 },
    counts: kit.total,
    venueName: order.venue.name,
    fontPair: (order.fontPair as 'cairo_inter') ?? 'cairo_inter',
    colorTheme: order.colorTheme,
  });
}

async function parentTemplate(order: PhysicalMenuOrder): Promise<PhysicalMenuTemplate | null> {
  if (!order.parentOrderId) return null;
  const parent = await prisma.physicalMenuOrder.findUnique({
    where: { id: order.parentOrderId },
    include: { template: true },
  });
  return parent?.template ?? null;
}

export type OrderFileKind = 'menu' | 'tiles';

/**
 * The stored print file, or a fresh render when there is none (seeded orders, lost storage).
 * A fresh render of an order past the proof is stored so every download is the same file.
 */
export async function orderFile(order: OrderRow, kind: OrderFileKind): Promise<Buffer> {
  const url = kind === 'menu' ? order.pdfUrl : order.tileSheetPdfUrl;
  const key = url ? keyFromUrl(url) : null;
  if (key) {
    const stored = await getStorage().get(key);
    if (stored) return stored.body;
  }
  const pdf = kind === 'menu' ? await renderMenuFor(order) : await renderTilesFor(order);
  try {
    const saved = await saveFile(pdf, {
      folder: 'physical-menu',
      extension: 'pdf',
      contentType: 'application/pdf',
      name: kind === 'menu' ? 'menu' : 'tiles',
    });
    await prisma.physicalMenuOrder.update({
      where: { id: order.id },
      data: kind === 'menu' ? { pdfUrl: saved } : { tileSheetPdfUrl: saved },
    });
  } catch (err) {
    log().warn({ err, orderId: order.id }, 'physical menu file could not be stored');
  }
  return pdf;
}

/** Generates the proof: slots from the current digital menu, menu PDF and tile sheet PDF. */
export async function generateProof(auth: AuthContext, id: string, at: Date): Promise<PhysicalMenuOrderView> {
  const order = await requireOrder(auth, id, 'physical_menu:order');
  if (order.kind !== 'menu' || !['draft', 'proof_ready'].includes(order.status)) {
    throw new ApiError('INVALID_TRANSITION', 'The proof can only be generated for a draft', {
      details: { status: order.status },
    });
  }
  const config = configOf(order);
  const prepared = await prepare(order.venueId, order.venue.businessId, config);
  assertFits(prepared);
  const slots = prepared.content.slots.map((s, index) => ({
    slotIndex: index,
    itemId: s.itemId,
    variantId: s.variantId,
    label: s.label,
    printedMillimes: s.priceMillimes,
    tiles: priceToTiles(s.priceMillimes, config.priceFormat, prepared.slotWidth),
  }));
  await prisma.$transaction(async (tx) => {
    await tx.physicalMenuSlot.deleteMany({ where: { physicalMenuOrderId: order.id } });
    await tx.physicalMenuSlot.createMany({
      data: slots.map((s) => ({
        physicalMenuOrderId: order.id,
        itemId: s.itemId,
        variantId: s.variantId,
        slotIndex: s.slotIndex,
        label: s.label,
        printedMillimes: s.printedMillimes,
        currentTiles: s.tiles,
        syncedAt: at,
      })),
    });
    await tx.physicalMenuOrder.update({
      where: { id: order.id },
      data: {
        ...configData(config, prepared, order.colorTheme),
        digitSlots: slots as unknown as Prisma.InputJsonValue,
        spareInventory: prepared.kit.spares as unknown as Prisma.InputJsonValue,
        pdfUrl: null,
        tileSheetPdfUrl: null,
        outOfSyncCount: 0,
        layoutChanged: false,
      },
    });
  });
  const fresh = (await loadOrderRow(order.id)) as OrderRow;
  const [menuPdf, tilesPdf] = await Promise.all([renderMenuFor(fresh), renderTilesFor(fresh)]);
  const [pdfUrl, tileSheetPdfUrl] = await Promise.all([
    saveFile(menuPdf, { folder: 'physical-menu', extension: 'pdf', contentType: 'application/pdf', name: 'menu' }),
    saveFile(tilesPdf, { folder: 'physical-menu', extension: 'pdf', contentType: 'application/pdf', name: 'tiles' }),
  ]);
  await prisma.physicalMenuOrder.update({
    where: { id: order.id },
    data: { pdfUrl, tileSheetPdfUrl, status: 'proof_ready' },
  });
  await audit(auth, 'physical_menu.proof', 'physical_menu_order', order.id, {
    status: { from: order.status, to: 'proof_ready' },
    slots: slots.length,
  });
  return orderView(order.id);
}

function configOf(order: OrderRow): MenuConfig {
  return {
    templateId: order.templateId ?? '',
    size: order.size as MenuConfig['size'],
    customSizeMm: readSize(order.customSizeMm),
    material: order.material as MenuConfig['material'],
    quantity: order.quantity,
    menuId: order.menuId,
    sectionsIncluded: order.sectionsIncluded,
    itemsIncluded: order.itemsIncluded,
    language: order.language,
    priceFormat: order.priceFormat,
    headroom: order.headroom,
    colorTheme: order.colorTheme ?? undefined,
    logoPlacement: order.logoPlacement as MenuConfig['logoPlacement'],
    fontPair: order.fontPair as MenuConfig['fontPair'],
  };
}

/**
 * Approves the proof. Prices edited since the proof are folded in silently (no digits are
 * printed, only the tile kit changes); a changed layout (items added/removed, wider slots) asks
 * for a new proof (409 `CONFLICT`, `details.reason = 'proof_outdated'`).
 */
export async function approveProof(auth: AuthContext, id: string, at: Date): Promise<PhysicalMenuOrderView> {
  const order = await requireOrder(auth, id, 'physical_menu:approve_proof');
  if (order.status !== 'proof_ready') {
    throw new ApiError('INVALID_TRANSITION', 'There is no proof to approve', { details: { status: order.status } });
  }
  const config = configOf(order);
  const prepared = await prepare(order.venueId, order.venue.businessId, config);
  const slots = await prisma.physicalMenuSlot.findMany({
    where: { physicalMenuOrderId: id },
    orderBy: { slotIndex: 'asc' },
  });
  const sameLayout =
    prepared.slotWidth === order.slotWidth &&
    slots.length === prepared.content.slots.length &&
    slots.every((s, i) => {
      const c = prepared.content.slots[i];
      return c && s.itemId === c.itemId && (s.variantId ?? null) === c.variantId && readTranslations(s.label).fr === c.label.fr;
    });
  if (!sameLayout) {
    throw new ApiError('CONFLICT', 'The menu changed since the proof: generate a new proof', {
      details: { reason: 'proof_outdated' },
    });
  }
  await prisma.$transaction(async (tx) => {
    for (const [i, slot] of slots.entries()) {
      const c = prepared.content.slots[i];
      if (!c || c.priceMillimes === slot.printedMillimes) continue;
      await tx.physicalMenuSlot.update({
        where: { id: slot.id },
        data: {
          printedMillimes: c.priceMillimes,
          currentTiles: priceToTiles(c.priceMillimes, order.priceFormat, order.slotWidth),
        },
      });
    }
    await tx.physicalMenuOrder.update({
      where: { id },
      data: {
        status: 'approved',
        proofApprovedAt: at,
        digitKit: prepared.kit as unknown as Prisma.InputJsonValue,
        spareInventory: prepared.kit.spares as unknown as Prisma.InputJsonValue,
        priceMillimes: prepared.quote.price.totalMillimes,
        priceBreakdown: prepared.quote.price as unknown as Prisma.InputJsonValue,
        // A new kit means a new tile sheet.
        ...(prepared.kit.totalTiles !== readKit(order.digitKit)?.totalTiles ||
        JSON.stringify(prepared.kit.total) !== JSON.stringify(readKit(order.digitKit)?.total)
          ? { tileSheetPdfUrl: null }
          : {}),
      },
    });
  });
  await audit(auth, 'physical_menu.approve', 'physical_menu_order', id, {
    status: { from: 'proof_ready', to: 'approved' },
  });
  return orderView(id);
}

// ─────────────────────────────────────────────────────────────────────────────
// Payment
// ─────────────────────────────────────────────────────────────────────────────

export interface PayResult {
  order: PhysicalMenuOrderView;
  payment: ReturnType<typeof toPaymentDto>;
}

/**
 * Stores the shipping address and starts the payment. Konnect: the client inits the payment and
 * redirects; the order becomes `paid` from the payment hook. Cash on delivery: the order is
 * confirmed (`paid`) at once and its payment stays `pending` until delivery. A payment opened with
 * the other method is closed first, so the order can only be paid once.
 */
export async function payOrder(
  auth: AuthContext,
  id: string,
  input: { shippingAddress: ShippingAddress; paymentMethod: 'cash' | 'konnect' },
  at: Date,
): Promise<PayResult> {
  const order = await requireOrder(auth, id, 'physical_menu:pay');
  if (order.status !== 'approved') {
    throw new ApiError('INVALID_TRANSITION', 'Approve the proof before paying', { details: { status: order.status } });
  }
  if (order.priceMillimes <= 0) throw new ApiError('BAD_REQUEST', 'Nothing to pay');
  const reusable = await prisma.payment.findFirst({
    where: {
      purpose: 'physical_menu',
      refId: id,
      provider: input.paymentMethod,
      amountMillimes: order.priceMillimes,
      status: 'pending',
    },
    orderBy: { createdAt: 'desc' },
    select: { id: true },
  });
  const alreadyPaid = await closeOpenPayments(
    { purpose: 'physical_menu', refId: id, exceptId: reusable?.id },
    'payment_method_changed',
  );
  if (alreadyPaid) {
    throw new ApiError('CONFLICT', 'This order is already paid', { details: { reason: 'already_paid' } });
  }
  await prisma.physicalMenuOrder.update({
    where: { id },
    data: {
      shippingAddress: input.shippingAddress as unknown as Prisma.InputJsonValue,
      paymentMethod: input.paymentMethod,
      paymentStatus: 'pending',
    },
  });
  const payment = await createPayment({
    purpose: 'physical_menu',
    refId: id,
    amountMillimes: order.priceMillimes,
    provider: input.paymentMethod,
    userId: auth.user?.id ?? null,
    businessId: order.venue.businessId,
    meta: { kind: order.kind },
  });
  if (input.paymentMethod === 'cash') {
    await markOrderPaid(id, at, { paymentStatus: 'pending', actor: auth });
  }
  return { order: await orderView(id), payment: toPaymentDto(payment) };
}

/**
 * Moves an approved order to `paid` (idempotent) and starts tracking it for the Swap Guide.
 * Used by cash on delivery and by the Konnect payment hook.
 */
export async function markOrderPaid(
  id: string,
  at: Date,
  options: { paymentStatus: 'paid' | 'pending'; method?: 'cash' | 'konnect'; actor?: AuthContext | null },
): Promise<void> {
  const order = await prisma.physicalMenuOrder.findUnique({ where: { id } });
  if (!order) return;
  if (order.status === 'approved') {
    const updated = await prisma.physicalMenuOrder.updateMany({
      where: { id, status: 'approved' },
      data: {
        status: 'paid',
        paidAt: at,
        paymentStatus: options.paymentStatus,
        ...(options.method ? { paymentMethod: options.method } : {}),
      },
    });
    if (updated.count === 0) return;
    await audit(options.actor ?? { id: null, label: 'payments' }, 'physical_menu.paid', 'physical_menu_order', id, {
      status: { from: 'approved', to: 'paid' },
      payment: options.paymentStatus,
    });
    if (order.kind === 'menu') await recomputePhysicalMenuSync(id);
    await notifyStatus(id, 'paid');
  } else if (options.paymentStatus === 'paid' && order.paymentStatus !== 'paid') {
    await prisma.physicalMenuOrder.update({
      where: { id },
      data: { paymentStatus: 'paid', ...(options.method ? { paymentMethod: options.method } : {}) },
    });
  }
  // Paid: nothing else may be collected for this order (e.g. cash at delivery after a card payment).
  if (options.paymentStatus === 'paid') await closeOpenPayments({ purpose: 'physical_menu', refId: id }, 'paid_otherwise');
}

export { readKit };
