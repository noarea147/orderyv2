import { prisma } from '@ordery/db';
import {
  SEED_MAIN_VENUE,
  SEED_PHYSICAL_ORDER_IN_PRODUCTION,
  SEED_PHYSICAL_ORDER_OUT_OF_SYNC,
} from '@ordery/db/seed-constants';
import {
  DEFAULT_PLAN_LIMITS,
  computeDigitKit,
  computePhysicalMenuPrice,
  partnerSpecSchema,
  suggestRefillKit,
  totalTiles,
  type TileCounts,
} from '@ordery/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { PATCH as adminPatch } from '@/app/api/v1/admin/physical-orders/[orderId]/route';
import { GET as exportZip } from '@/app/api/v1/admin/physical-orders/[orderId]/export.zip/route';
import { GET as adminQueue } from '@/app/api/v1/admin/physical-orders/route';
import { DELETE as deleteTemplate, PATCH as patchTemplate } from '@/app/api/v1/admin/templates/[templateId]/route';
import { POST as createTemplate } from '@/app/api/v1/admin/templates/route';
import { PATCH as patchPrice } from '@/app/api/v1/biz/items/[itemId]/price/route';
import { POST as approve } from '@/app/api/v1/biz/physical-menu/[orderId]/approve/route';
import { POST as cancel } from '@/app/api/v1/biz/physical-menu/[orderId]/cancel/route';
import { GET as digitKit } from '@/app/api/v1/biz/physical-menu/[orderId]/digit-kit/route';
import { POST as markSynced } from '@/app/api/v1/biz/physical-menu/[orderId]/mark-synced/route';
import { GET as menuPdf } from '@/app/api/v1/biz/physical-menu/[orderId]/menu.pdf/route';
import { POST as pay } from '@/app/api/v1/biz/physical-menu/[orderId]/pay/route';
import { POST as proof } from '@/app/api/v1/biz/physical-menu/[orderId]/proof/route';
import { POST as refillKit } from '@/app/api/v1/biz/physical-menu/[orderId]/refill-kit/route';
import { GET as getOrder, PUT as putOrder } from '@/app/api/v1/biz/physical-menu/[orderId]/route';
import { GET as swapGuidePdf } from '@/app/api/v1/biz/physical-menu/[orderId]/swap-guide.pdf/route';
import { GET as swapGuide } from '@/app/api/v1/biz/physical-menu/[orderId]/swap-guide/route';
import { GET as tilesPdf } from '@/app/api/v1/biz/physical-menu/[orderId]/tiles.pdf/route';
import { POST as previewPdf } from '@/app/api/v1/biz/physical-menu/preview.pdf/route';
import { POST as quote } from '@/app/api/v1/biz/physical-menu/quote/route';
import { GET as listOrders, POST as createOrder } from '@/app/api/v1/biz/physical-menu/route';
import { GET as preview } from '@/app/api/v1/biz/physical-menu/templates/[templateId]/preview.svg/route';
import { GET as listTemplates } from '@/app/api/v1/biz/physical-menu/templates/route';
import { latestEmailTo } from '@/server/email';
import { readZip } from '@/server/physical-menu/zip';
import { newOwner, type TestOwner } from './biz-helpers';
import { call, ORIGIN, tokenFor, type ErrorBody } from './helpers';

const WALL = 'seed_template_wall_board_classic';
const STAND = 'seed_template_table_stand_a5';

interface OrderView {
  id: string;
  status: string;
  kind: string;
  slotWidth: number;
  slotCount: number;
  priceMillimes: number;
  priceBreakdown: { discountMillimes: number; totalMillimes: number } | null;
  paymentStatus: string | null;
  paymentMethod: string | null;
  outOfSyncCount: number;
  layoutChanged: boolean;
  spareInventory: TileCounts | null;
  digitKit: { total: TileCounts; spares: TileCounts; totalTiles: number } | null;
  menuPdfUrl: string | null;
  tileSheetPdfUrl: string | null;
  timeline?: { status: string; reached: boolean }[];
}

interface Guide {
  slots: {
    slotId: string;
    itemName: string;
    currentTiles: string;
    newTiles: string | null;
    oldMillimes: number;
    newMillimes: number;
    swaps: { position: number; remove: string; add: string }[];
    error: { code: string } | null;
  }[];
  outOfSyncCount: number;
  errorCount: number;
  tilesNeeded: TileCounts;
  tilesReleased: TileCounts;
  spareInventory: TileCounts;
  remainingSpares: TileCounts;
  shortfall: TileCounts;
  needsRefill: boolean;
  suggestedRefill: TileCounts;
  refillQuote: { totalMillimes: number } | null;
  layoutChanged: boolean;
  layoutAdded: string[];
}

/** A fresh premium owner with a small menu: 3 drinks (one with Petit/Grand) and a 9,500 dish. */
async function ownerWithMenu(): Promise<
  TestOwner & { items: { express: string; citronnade: string; the: string; ojja: string }; sectionId: string }
> {
  const owner = await newOwner('premium', 'Café Physique');
  const menu = await prisma.menu.create({ data: { venueId: owner.venueId, name: 'Carte', isDefault: true } });
  const section = await prisma.menuSection.create({
    data: { menuId: menu.id, name: { fr: 'Boissons', ar: 'مشروبات', en: 'Drinks' }, order: 0 },
  });
  const mk = (key: string, fr: string, ar: string, price: number, order: number) =>
    prisma.menuItem.create({
      data: { sectionId: section.id, name: { fr, ar, en: fr }, priceMillimes: price, order },
    });
  const express = await mk('express', 'Express', 'إكسبرس', 2500, 0);
  const citronnade = await mk('citronnade', 'Citronnade', 'عصير ليمون', 4500, 1);
  const the = await mk('the', 'Thé', 'شاي', 0, 2);
  await prisma.itemVariant.createMany({
    data: [
      { itemId: the.id, name: 'Petit', nameAr: 'صغير', priceMillimes: 1500, order: 0 },
      { itemId: the.id, name: 'Grand', nameAr: 'كبير', priceMillimes: 2500, order: 1 },
    ],
  });
  const ojja = await mk('ojja', 'Ojja', 'عجة', 9500, 3);
  return { ...owner, items: { express: express.id, citronnade: citronnade.id, the: the.id, ojja: ojja.id }, sectionId: section.id };
}

const config = (venueId: string, extra: Record<string, unknown> = {}) => ({
  venueId,
  templateId: WALL,
  size: 'A2',
  material: 'pvc_forex',
  quantity: 1,
  language: 'fr_ar',
  priceFormat: 'full',
  ...extra,
});

describe('templates', () => {
  it('lists active templates with a generated SVG preview', async () => {
    const res = await call<{ items: { id: string; code: string; previewUrl: string }[] }>(listTemplates, '/x', {
      as: 'owner1',
    });
    expect(res.status).toBe(200);
    expect(res.body.items.map((t) => t.code)).toEqual(
      expect.arrayContaining(['wall_board_classic', 'table_stand_a5', 'tent_card', 'window_sticker']),
    );
    const svg = await preview(new Request(`${ORIGIN}/x?color=%23123456`), {
      params: Promise.resolve({ templateId: WALL }),
    });
    expect(svg.headers.get('content-type')).toContain('image/svg+xml');
    const body = await svg.text();
    expect(body.startsWith('<svg')).toBe(true);
    expect(body).toContain('#123456');
  });

  it('admin template CRUD validates the layout JSON; ordered templates are deactivated, not deleted', async () => {
    const bad = await call<ErrorBody>(createTemplate, '/x', {
      as: 'admin',
      method: 'POST',
      body: {
        code: 'bad_layout',
        name: 'Bad',
        format: 'wall_board',
        sizes: ['A3'],
        materials: ['pvc_forex'],
        basePriceMillimes: 10000,
        layout: { columns: 9, capacity: 10, tileMm: { width: 10, height: 14 } },
      },
    });
    expect(bad.status).toBe(422);
    const created = await call<{ id: string; layout: { qr: string } }>(createTemplate, '/x', {
      as: 'admin',
      method: 'POST',
      body: {
        code: 'test_board',
        name: 'Test board',
        format: 'wall_board',
        sizes: ['A3', 'A3'],
        materials: ['pvc_forex'],
        basePriceMillimes: 40000,
        layout: { columns: 2, capacity: 30, tileMm: { width: 12, height: 17 } },
      },
    });
    expect(created.status).toBe(201);
    expect(created.body.layout.qr).toBe('venue');
    const patched = await call<{ basePriceMillimes: number }>(patchTemplate, '/x', {
      as: 'admin',
      method: 'PATCH',
      params: { templateId: created.body.id },
      body: { basePriceMillimes: 45000 },
    });
    expect(patched.body.basePriceMillimes).toBe(45000);
    expect((await call(patchTemplate, '/x', { as: 'owner1', method: 'PATCH', params: { templateId: created.body.id }, body: {} })).status).toBe(403);
    const del = await call<{ deleted: boolean }>(deleteTemplate, '/x', {
      as: 'admin',
      method: 'DELETE',
      params: { templateId: created.body.id },
    });
    expect(del.body.deleted).toBe(true);
    const keep = await call<{ deactivated: boolean }>(deleteTemplate, '/x', {
      as: 'admin',
      method: 'DELETE',
      params: { templateId: WALL },
    });
    expect(keep.body.deactivated).toBe(true);
    await prisma.physicalMenuTemplate.update({ where: { id: WALL }, data: { active: true } });
  });
});

describe('quote', () => {
  let owner: Awaited<ReturnType<typeof ownerWithMenu>>;
  beforeAll(async () => {
    owner = await ownerWithMenu();
  });

  it('computes the price server-side: template × size × material × qty + tiles − plan discount + shipping', async () => {
    const res = await call<{
      itemCount: number;
      fits: boolean;
      slotWidth: number;
      shortFormatPossible: boolean;
      digitKit: { totalTiles: number; needed: TileCounts };
      discountPercent: number;
      price: { totalMillimes: number; discountMillimes: number; unitMillimes: number };
    }>(quote, '/x', owner.as({ method: 'POST', body: config(owner.venueId, { quantity: 2 }) }));
    expect(res.status).toBe(200);
    // 5 price rows: express, citronnade, thé petit + grand, ojja (all < 10 DT → 1 dinar digit).
    expect(res.body.itemCount).toBe(5);
    expect(res.body.fits).toBe(true);
    expect(res.body.slotWidth).toBe(1);
    expect(res.body.shortFormatPossible).toBe(true);
    const prices = [2500, 4500, 1500, 2500, 9500];
    const kit = computeDigitKit(prices, 'full', 3, { width: 1, copies: 2 });
    expect(res.body.digitKit.totalTiles).toBe(kit.totalTiles);
    expect(res.body.digitKit.needed['5']).toBe(kit.needed['5']);
    expect(res.body.discountPercent).toBe(DEFAULT_PLAN_LIMITS.premium.physicalMenuDiscountPercent);
    const expected = computePhysicalMenuPrice({
      basePriceMillimes: 85_000,
      sizeMultiplierPercent: 260,
      materialMultiplierPercent: 140,
      quantity: 2,
      tileCount: kit.totalTiles,
      tileUnitMillimes: 150,
      discountPercent: DEFAULT_PLAN_LIMITS.premium.physicalMenuDiscountPercent,
      shippingMillimes: 8_000,
    });
    expect(res.body.price).toEqual(expected);
    expect(Number.isInteger(res.body.price.totalMillimes)).toBe(true);
  });

  it('headroom keeps 2 dinar digits', async () => {
    const res = await call<{ slotWidth: number }>(
      quote,
      '/x',
      owner.as({ method: 'POST', body: config(owner.venueId, { headroom: true }) }),
    );
    expect(res.body.slotWidth).toBe(2);
  });

  it('refuses the short format when a price is not a multiple of 0,100 DT', async () => {
    await prisma.menuItem.update({ where: { id: owner.items.express }, data: { priceMillimes: 2450 } });
    const q = await call<{ shortFormatPossible: boolean }>(quote, '/x', owner.as({ method: 'POST', body: config(owner.venueId) }));
    expect(q.body.shortFormatPossible).toBe(false);
    const res = await call<ErrorBody>(
      quote,
      '/x',
      owner.as({ method: 'POST', body: config(owner.venueId, { priceFormat: 'short' }) }),
    );
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('SHORT_FORMAT_PRECISION');
    await prisma.menuItem.update({ where: { id: owner.items.express }, data: { priceMillimes: 2500 } });
    const ok = await call(quote, '/x', owner.as({ method: 'POST', body: config(owner.venueId, { priceFormat: 'short' }) }));
    expect(ok.status).toBe(200);
  });

  it('validates the template options and the selection', async () => {
    const size = await call<ErrorBody>(quote, '/x', owner.as({ method: 'POST', body: config(owner.venueId, { size: 'A5' }) }));
    expect(size.status).toBe(422);
    const items = await call<{ itemCount: number }>(
      quote,
      '/x',
      owner.as({ method: 'POST', body: config(owner.venueId, { itemsIncluded: [owner.items.the] }) }),
    );
    expect(items.body.itemCount).toBe(2);
    const other = await call<ErrorBody>(quote, '/x', owner.as({ method: 'POST', body: config(SEED_MAIN_VENUE.id) }));
    expect(other.status).toBe(404);
  });

  it('reports "too many items" for a template that cannot hold the selection', async () => {
    const res = await call<{ fits: boolean; itemCount: number; capacity: number }>(quote, '/x', {
      as: 'owner1',
      method: 'POST',
      body: config(SEED_MAIN_VENUE.id, { templateId: STAND, size: 'A5', material: 'acrylic', language: 'fr' }),
    });
    expect(res.status).toBe(200);
    expect(res.body.fits).toBe(false);
    expect(res.body.capacity).toBeLessThan(res.body.itemCount);
    const create = await call<ErrorBody>(createOrder, '/x', {
      as: 'owner1',
      method: 'POST',
      body: config(SEED_MAIN_VENUE.id, { templateId: STAND, size: 'A5', material: 'acrylic', language: 'fr' }),
    });
    expect(create.status).toBe(422);
    expect(create.body.error.details?.reason).toBe('too_many_items');
  });

  it('renders a live PDF preview without saving anything', async () => {
    const before = await prisma.physicalMenuOrder.count({ where: { venueId: owner.venueId } });
    const res = await previewPdf(
      new Request(`${ORIGIN}/x`, {
        method: 'POST',
        headers: { authorization: `Bearer ${owner.token}`, 'content-type': 'application/json' },
        body: JSON.stringify(config(owner.venueId)),
      }),
      { params: Promise.resolve({}) },
    );
    expect(res.status).toBe(200);
    expect(Buffer.from(await res.arrayBuffer()).subarray(0, 4).toString()).toBe('%PDF');
    expect(await prisma.physicalMenuOrder.count({ where: { venueId: owner.venueId } })).toBe(before);
  });
});

describe('order → proof → pay → fulfilment → Swap Guide → mark synced', () => {
  let owner: Awaited<ReturnType<typeof ownerWithMenu>>;
  let orderId = '';
  beforeAll(async () => {
    owner = await ownerWithMenu();
  });

  it('creates a draft, edits it and generates the proof (slots + both PDFs)', async () => {
    const created = await call<OrderView>(createOrder, '/x', owner.as({ method: 'POST', body: config(owner.venueId) }));
    expect(created.status).toBe(201);
    expect(created.body.status).toBe('draft');
    orderId = created.body.id;
    const params = { orderId };
    const edited = await call<OrderView>(
      putOrder,
      '/x',
      owner.as({ method: 'PUT', params, body: config(owner.venueId, { headroom: false, language: 'fr' }) }),
    );
    expect(edited.status).toBe(200);
    // Approving before the proof is refused.
    expect((await call<ErrorBody>(approve, '/x', owner.as({ method: 'POST', params }))).body.error.code).toBe(
      'INVALID_TRANSITION',
    );
    const res = await call<OrderView>(proof, '/x', owner.as({ method: 'POST', params }));
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('proof_ready');
    expect(res.body.slotCount).toBe(5);
    expect(res.body.slotWidth).toBe(1);
    const slots = await prisma.physicalMenuSlot.findMany({ where: { physicalMenuOrderId: orderId }, orderBy: { slotIndex: 'asc' } });
    expect(slots.map((s) => s.currentTiles)).toEqual(['2,500', '4,500', '1,500', '2,500', '9,500']);
    expect(slots[2]?.label).toMatchObject({ fr: 'Thé — Petit' });
    for (const handler of [menuPdf, tilesPdf]) {
      const file = await handler(
        new Request(`${ORIGIN}/x`, { headers: { authorization: `Bearer ${owner.token}` } }),
        { params: Promise.resolve(params) },
      );
      expect(file.status).toBe(200);
      expect(file.headers.get('content-type')).toBe('application/pdf');
      expect(Buffer.from(await file.arrayBuffer()).subarray(0, 4).toString()).toBe('%PDF');
    }
    const kit = await call<{ lines: { tile: string; needed: number; spares: number }[] }>(
      digitKit,
      '/x',
      owner.as({ params }),
    );
    // "You need 5× '5'": 2,500 4,500 1,500 2,500 9,500 → five 5s and ten 0s.
    expect(kit.body.lines.find((l) => l.tile === '5')?.needed).toBe(5);
    expect(kit.body.lines.find((l) => l.tile === '0')?.needed).toBe(10);
    expect(kit.body.lines.find((l) => l.tile === '0')?.spares).toBe(3);
  });

  it('approves (folding in a price edited since the proof), refuses manager payment, pays cash on delivery', async () => {
    const params = { orderId };
    await prisma.menuItem.update({ where: { id: owner.items.express }, data: { priceMillimes: 2800 } });
    const approved = await call<OrderView>(approve, '/x', owner.as({ method: 'POST', params }));
    expect(approved.status).toBe(200);
    expect(approved.body.status).toBe('approved');
    const slot = await prisma.physicalMenuSlot.findFirst({ where: { physicalMenuOrderId: orderId, itemId: owner.items.express } });
    expect(slot?.currentTiles).toBe('2,800');
    const address = {
      recipientName: 'Sana Ben Ali',
      governorate: 'tunis',
      city: 'La Marsa',
      address: '12 rue du Maroc, La Marsa',
      phone: '+216 98 123 456',
    };
    const paid = await call<{ order: OrderView; payment: { status: string; provider: string } }>(
      pay,
      '/x',
      owner.as({ method: 'POST', params, body: { shippingAddress: address, paymentMethod: 'cash' } }),
    );
    expect(paid.status).toBe(200);
    expect(paid.body.order.status).toBe('paid');
    expect(paid.body.order.paymentStatus).toBe('pending');
    expect(paid.body.payment).toMatchObject({ status: 'pending', provider: 'cash' });
    expect(latestEmailTo(owner.email)?.subject).toBeTruthy();
    // Cancelling a paid order is reserved to Ordery.
    expect((await call(cancel, '/x', owner.as({ method: 'POST', params }))).status).toBe(409);
  });

  it('admin moves it through production with validated transitions; delivery settles the cash payment', async () => {
    const params = { orderId };
    const queue = await call<{ items: { id: string }[] }>(adminQueue, '/x?status=paid', { as: 'admin' });
    expect(queue.body.items.some((o) => o.id === orderId)).toBe(true);
    expect((await call(adminQueue, '/x', { as: 'owner1' })).status).toBe(403);
    const skip = await call<ErrorBody>(adminPatch, '/x', { as: 'admin', method: 'PATCH', params, body: { status: 'delivered' } });
    expect(skip.status).toBe(409);
    expect(skip.body.error.code).toBe('INVALID_TRANSITION');
    for (const status of ['in_production', 'shipped', 'delivered']) {
      const res = await call<OrderView>(adminPatch, '/x', {
        as: 'admin',
        method: 'PATCH',
        params,
        body: { status, trackingNote: status === 'shipped' ? 'Aramex TN-1234' : undefined },
      });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe(status);
    }
    const detail = await call<OrderView>(getOrder, '/x', owner.as({ params }));
    expect(detail.body.paymentStatus).toBe('paid');
    expect(detail.body.timeline?.every((s) => s.reached)).toBe(true);
    const notes = await prisma.notification.count({
      where: { type: 'physical_menu_status', payload: { path: ['physicalMenuOrderId'], equals: orderId } },
    });
    expect(notes).toBeGreaterThanOrEqual(4);
  });

  it('a price change marks it out of sync; the Swap Guide lists the tile swaps; mark synced clears it', async () => {
    const params = { orderId };
    const change = await call(patchPrice, '/x', owner.as({ method: 'PATCH', params: { itemId: owner.items.citronnade }, body: { priceMillimes: 5000 } }));
    expect(change.status).toBe(200);
    const list = await call<{ items: OrderView[] }>(listOrders, `/x?venueId=${owner.venueId}`, owner.as());
    expect(list.body.items.find((o) => o.id === orderId)?.outOfSyncCount).toBe(1);
    const guide = await call<Guide>(swapGuide, '/x', owner.as({ params }));
    expect(guide.status).toBe(200);
    expect(guide.body.outOfSyncCount).toBe(1);
    const slot = guide.body.slots[0];
    expect(slot).toMatchObject({ itemName: 'Citronnade', currentTiles: '4,500', newTiles: '5,000', oldMillimes: 4500, newMillimes: 5000 });
    // Spec example: 4,500 → 5,000 = tile 1 "4"→"5" and tile 3 "5"→"0".
    expect(slot?.swaps).toEqual([
      { position: 1, remove: '4', add: '5' },
      { position: 3, remove: '5', add: '0' },
    ]);
    expect(guide.body.tilesNeeded['5']).toBe(1);
    expect(guide.body.tilesNeeded['0']).toBe(1);
    expect(guide.body.tilesReleased['4']).toBe(1);
    expect(guide.body.remainingSpares['4']).toBe(guide.body.spareInventory['4'] + 1);
    expect(guide.body.needsRefill).toBe(false);
    const pdf = await swapGuidePdf(new Request(`${ORIGIN}/x`, { headers: { authorization: `Bearer ${owner.token}` } }), {
      params: Promise.resolve(params),
    });
    expect(Buffer.from(await pdf.arrayBuffer()).subarray(0, 4).toString()).toBe('%PDF');

    const before = guide.body.spareInventory;
    const synced = await call<{ synced: number; guide: Guide }>(markSynced, '/x', owner.as({ method: 'POST', params, body: {} }));
    expect(synced.status).toBe(200);
    expect(synced.body.synced).toBe(1);
    expect(synced.body.guide.outOfSyncCount).toBe(0);
    expect(synced.body.guide.slots).toEqual([]);
    const order = await prisma.physicalMenuOrder.findUniqueOrThrow({ where: { id: orderId } });
    expect(order.outOfSyncCount).toBe(0);
    const inv = order.spareInventory as TileCounts;
    expect(inv['5']).toBe(before['5'] - 1 + 1); // one 5 put on (the 4,5→5), one 5 released (,500→,000)
    expect(inv['4']).toBe(before['4'] + 1);
    expect(inv['0']).toBe(before['0'] - 1 + 0);
    const slotRow = await prisma.physicalMenuSlot.findFirst({ where: { physicalMenuOrderId: orderId, itemId: owner.items.citronnade } });
    expect(slotRow?.currentTiles).toBe('5,000');
  });

  it('flags a slot that overflows ("slot too small, reprint needed") and a layout change', async () => {
    const params = { orderId };
    await call(patchPrice, '/x', owner.as({ method: 'PATCH', params: { itemId: owner.items.ojja }, body: { priceMillimes: 10000 } }));
    await prisma.menuItem.create({
      data: { sectionId: owner.sectionId, name: { fr: 'Lablabi', ar: 'لبلابي' }, priceMillimes: 4000, order: 9 },
    });
    const guide = await call<Guide>(swapGuide, '/x', owner.as({ params }));
    expect(guide.body.errorCount).toBe(1);
    const bad = guide.body.slots.find((s) => s.error);
    expect(bad?.error?.code).toBe('SLOT_TOO_SMALL');
    expect(bad?.newTiles).toBeNull();
    expect(guide.body.layoutChanged).toBe(true);
    expect(guide.body.layoutAdded).toContain('Lablabi');
    // Mark synced cannot fix it by hand: it stays out of sync.
    const synced = await call<{ synced: number; skipped: number }>(markSynced, '/x', owner.as({ method: 'POST', params, body: {} }));
    expect(synced.body).toMatchObject({ synced: 0, skipped: 1 });
    await call(patchPrice, '/x', owner.as({ method: 'PATCH', params: { itemId: owner.items.ojja }, body: { priceMillimes: 9500 } }));
  });

  it('suggests a refill kit when the spares run out; the delivered refill credits the spare kit', async () => {
    const params = { orderId };
    const zero = Object.fromEntries(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '_'].map((c) => [c, 0]));
    await prisma.physicalMenuOrder.update({ where: { id: orderId }, data: { spareInventory: zero } });
    // 2,800 → 3,200 needs a "3" and a "2"; the released "2" covers the second position.
    await call(patchPrice, '/x', owner.as({ method: 'PATCH', params: { itemId: owner.items.express }, body: { priceMillimes: 3200 } }));
    const guide = await call<Guide>(swapGuide, '/x', owner.as({ params }));
    expect(guide.body.needsRefill).toBe(true);
    expect(guide.body.shortfall['3']).toBe(1);
    expect(guide.body.suggestedRefill).toEqual(suggestRefillKit(guide.body.shortfall, 3));
    expect(guide.body.refillQuote?.totalMillimes).toBeGreaterThan(0);

    // Waiters read the guide but cannot mark it synced; managers cannot pay for a refill.
    const seeded = { orderId: SEED_PHYSICAL_ORDER_OUT_OF_SYNC };
    expect((await call(swapGuide, '/x', { as: 'waiter', params: seeded })).status).toBe(200);
    expect((await call(markSynced, '/x', { as: 'waiter', method: 'POST', params: seeded, body: {} })).status).toBe(403);
    expect((await call(refillKit, '/x', { as: 'manager', method: 'POST', params: seeded, body: {} })).status).toBe(403);
    expect((await call(swapGuide, '/x', { as: 'owner2', params: seeded })).status).toBe(404);

    const refill = await call<{ order: OrderView & { parentOrderId: string }; payment: { amountMillimes: number } }>(
      refillKit,
      '/x',
      owner.as({ method: 'POST', params, body: { paymentMethod: 'cash' } }),
    );
    expect(refill.status).toBe(201);
    expect(refill.body.order).toMatchObject({ kind: 'refill_kit', status: 'paid', parentOrderId: orderId });
    expect(refill.body.order.digitKit?.totalTiles).toBe(totalTiles(guide.body.suggestedRefill));
    expect(refill.body.payment.amountMillimes).toBe(guide.body.refillQuote?.totalMillimes);
    expect(refill.body.order.tileSheetPdfUrl).toBeTruthy();
    for (const status of ['in_production', 'shipped', 'delivered']) {
      await call(adminPatch, '/x', { as: 'admin', method: 'PATCH', params: { orderId: refill.body.order.id }, body: { status } });
    }
    const after = await call<Guide>(swapGuide, '/x', owner.as({ params }));
    expect(after.body.spareInventory['3']).toBe(guide.body.suggestedRefill['3']);
    expect(after.body.needsRefill).toBe(false);
  });

  it('exports a partner ZIP with both PDFs and the JSON spec', async () => {
    const res = await exportZip(new Request(`${ORIGIN}/x`, { headers: { authorization: `Bearer ${await tokenFor('admin')}` } }), {
      params: Promise.resolve({ orderId }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/zip');
    const files = readZip(Buffer.from(await res.arrayBuffer()));
    const names = [...files.keys()].map((n) => n.split('/').pop());
    expect(names.sort()).toEqual(['menu.pdf', 'spec.json', 'tiles.pdf']);
    const specEntry = [...files.entries()].find(([n]) => n.endsWith('spec.json'))?.[1];
    const spec = JSON.parse(String(specEntry));
    expect(partnerSpecSchema.parse(spec)).toMatchObject({ orderId, material: 'pvc_forex', quantity: 1, slotCount: 5 });
    const pdf = [...files.entries()].find(([n]) => n.endsWith('menu.pdf'))?.[1];
    expect(pdf?.subarray(0, 4).toString()).toBe('%PDF');
  });
});

describe('seeded demo orders', () => {
  it('the out-of-sync wall board shows exactly the 3 seeded price changes', async () => {
    const res = await call<Guide & { width: number }>(swapGuide, '/x', {
      as: 'owner1',
      params: { orderId: SEED_PHYSICAL_ORDER_OUT_OF_SYNC },
    });
    expect(res.status).toBe(200);
    expect(res.body.outOfSyncCount).toBe(3);
    expect(res.body.errorCount).toBe(0);
    expect(res.body.width).toBe(2);
    const byOld = Object.fromEntries(res.body.slots.map((s) => [`${s.currentTiles}→${s.newTiles}`, s]));
    expect(Object.keys(byOld).sort()).toEqual(['_4,500→_5,000', '_5,000→_5,500', '_9,500→10,500'].sort());
    expect(byOld['_4,500→_5,000']?.swaps).toEqual([
      { position: 2, remove: '4', add: '5' },
      { position: 4, remove: '5', add: '0' },
    ]);
    expect(byOld['_9,500→10,500']?.swaps).toEqual([
      { position: 1, remove: '_', add: '1' },
      { position: 2, remove: '9', add: '0' },
    ]);
    const list = await call<{ items: OrderView[] }>(listOrders, `/x?venueId=${SEED_MAIN_VENUE.id}`, { as: 'owner1' });
    expect(list.body.items.find((o) => o.id === SEED_PHYSICAL_ORDER_OUT_OF_SYNC)?.outOfSyncCount).toBe(3);
  });

  it('seeded orders without stored PDFs render them on demand', async () => {
    const res = await menuPdf(
      new Request(`${ORIGIN}/x`, { headers: { authorization: `Bearer ${await tokenFor('owner1')}` } }),
      { params: Promise.resolve({ orderId: SEED_PHYSICAL_ORDER_IN_PRODUCTION }) },
    );
    expect(res.status).toBe(200);
    expect(Buffer.from(await res.arrayBuffer()).subarray(0, 4).toString()).toBe('%PDF');
  }, 60_000);
});
