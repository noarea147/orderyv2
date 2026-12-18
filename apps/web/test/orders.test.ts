import { prisma } from '@ordery/db';
import { SEED_MAIN_VENUE } from '@ordery/db/seed-constants';
import { reorderChangeText, type ReorderResponse } from '@ordery/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { POST as createRoute } from '@/app/api/v1/orders/route';
import { GET as getRoute } from '@/app/api/v1/orders/[orderId]/route';
import { POST as cancelRoute } from '@/app/api/v1/orders/[orderId]/cancel/route';
import { GET as reorderRoute } from '@/app/api/v1/orders/[orderId]/reorder/route';
import { GET as streamRoute } from '@/app/api/v1/orders/[orderId]/stream/route';
import { GET as myOrdersRoute } from '@/app/api/v1/me/orders/route';
import { PATCH as statusRoute } from '@/app/api/v1/biz/orders/[orderId]/route';
import { POST as unavailableRoute } from '@/app/api/v1/biz/orders/[orderId]/items/[orderItemId]/unavailable/route';
import { POST as markPaidRoute } from '@/app/api/v1/biz/orders/[orderId]/mark-paid/route';
import { GET as boardRoute } from '@/app/api/v1/biz/venues/[venueId]/orders/board/route';
import { GET as historyRoute } from '@/app/api/v1/biz/venues/[venueId]/orders/route';
import { POST as staffOrder } from '@/app/api/v1/biz/venues/[venueId]/orders/route';
import { PATCH as moveTable } from '@/app/api/v1/biz/orders/[orderId]/table/route';
import { sectionMatch, splitAmounts, stationTickets } from '@/app/dashboard/orders/_components/station-logic';
import { GET as exportRoute } from '@/app/api/v1/biz/venues/[venueId]/orders/export/route';
import { POST as initRoute } from '@/app/api/v1/payments/[id]/init/route';
import { POST as serviceRoute } from '@/app/api/v1/service-requests/route';
import { PATCH as ackRoute } from '@/app/api/v1/biz/service-requests/[requestId]/route';
import { POST as refundRoute } from '@/app/api/v1/admin/payments/[paymentId]/refund/route';
import { listRefundsDue } from '@/server/admin/refunds';
import { adminDashboard } from '@/server/admin/stats';
import { ApiError } from '@/server/errors';
import { KonnectProvider, setPaymentProvider, settlePayment } from '@/server/payments';
import { MemoryRateLimiter, setRateLimiter } from '@/server/rate-limit';
import { planReorder } from '@/server/orders/reorder';
import { priceOrder, type CatalogItem } from '@/server/orders/pricing';
import { channels, subscribe, type SseEvent } from '@/server/sse';
import type { OrderView } from '@/server/orders/dto';
import { call, ORIGIN, type ErrorBody, type UserKey } from './helpers';

const VENUE = SEED_MAIN_VENUE.id;
const T1 = SEED_MAIN_VENUE.tableT1.qrToken;
/** Wednesday 18 Nov 2026, 11:00 in Tunis — open, breakfast menu active. */
const MORNING = '2026-11-18T10:00:00.000Z';
/** 16:00 in Tunis — breakfast menu over. */
const AFTERNOON = '2026-11-18T15:00:00.000Z';
/** 23:30 in Tunis on a Wednesday — closed. */
const LATE = '2026-11-18T22:30:00.000Z';

const GUEST = { guestName: 'Amira', guestPhone: '+216 22 123 456' };
const CAPPUCCINO = {
  itemId: 'seed_item_01_cappuccino',
  variantId: 'seed_var_01_cappuccino_2', // Grand 6,900
  optionIds: ['seed_opt_01_cappuccino_1', 'seed_opt_01_cappuccino_5'], // Lait +1,000 · Suppl. +800
  qty: 2,
};
const EXPRESS = { itemId: 'seed_item_01_express', qty: 1 }; // 2,800

let keyCounter = 0;
const newKey = () => `test-key-${Date.now()}-${++keyCounter}`;

interface PlaceOptions {
  body?: Record<string, unknown>;
  as?: UserKey;
  at?: string;
  headers?: Record<string, string>;
}

function place({ body = {}, as, at = MORNING, headers = {} }: PlaceOptions = {}) {
  return call<OrderView & ErrorBody>(createRoute, '/api/v1/orders', {
    method: 'POST',
    as,
    headers: { 'x-ordery-now': at, origin: ORIGIN, ...headers },
    body: {
      venueId: VENUE,
      type: 'dine_in',
      qrToken: T1,
      paymentMethod: 'cash',
      items: [CAPPUCCINO, EXPRESS],
      ...(as ? {} : GUEST),
      ...body,
    },
  });
}

function patchStatus(orderId: string, status: string, as: UserKey = 'waiter', reason?: string) {
  return call<OrderView & ErrorBody>(statusRoute, `/api/v1/biz/orders/${orderId}`, {
    method: 'PATCH',
    as,
    params: { orderId },
    headers: { 'x-ordery-now': MORNING },
    body: { status, ...(reason ? { reason } : {}) },
  });
}

const previousRateLimit = process.env.RATE_LIMIT_DISABLED;
beforeAll(() => {
  process.env.RATE_LIMIT_DISABLED = '1';
});
afterAll(() => {
  process.env.RATE_LIMIT_DISABLED = previousRateLimit;
});

describe('service stations', () => {
  it('keeps millime remainders in the split', () => {
    expect(splitAmounts(10000,3)).toEqual([{count:2,amount:3333},{count:1,amount:3334}]);
  });

  it('creates a staff ticket once and moves it only from its current table', async () => {
    const idempotencyKey = newKey();
    const send = (as: UserKey, changes = {}) =>
      call<{id:string}>(staffOrder, `/api/v1/biz/venues/${VENUE}/orders`, {
        method:'POST', as, params:{venueId:VENUE}, headers:{'x-ordery-now':MORNING},
        body:{ venueId:VENUE, type:'dine_in',qrToken:T1,items:[CAPPUCCINO,EXPRESS],
          paymentMethod:'cash',idempotencyKey,...changes },
      });
    expect((await send('editor')).status).toBe(403);
    expect((await send('waiter',{paymentMethod:'konnect'})).status).toBe(422);
    const result=await send('waiter');
    expect(result.status).toBe(201);
    expect(result.body).not.toHaveProperty('accessToken');
    const orderId=result.body.id;
    expect((await send('waiter')).body.id).toBe(orderId);
    const row=await prisma.order.findUniqueOrThrow({where:{id:orderId}});
    expect(row.userId).toBeNull();
    const target=await prisma.table.findFirstOrThrow({where:{venueId:VENUE,qrToken:{not:T1}}});
    const transfer=(as:UserKey)=>call<OrderView>(moveTable,`/api/v1/biz/orders/${orderId}/table`,{
      method:'PATCH',as,params:{orderId},body:{venueId:VENUE,from:row.tableId,to:target.id},
    });
    expect((await transfer('editor')).status).toBe(403);
    const moved=await transfer('waiter');
    expect(moved.body.table?.id).toBe(target.id);
    expect((await transfer('waiter')).status).toBe(409);
    expect(sectionMatch(moved.body,new Set([EXPRESS.itemId]))).toEqual({mixed:true,matches:true});
    const ready={...moved.body,status:'ready' as const};
    expect(stationTickets([moved.body,ready],'prep')).toEqual([moved.body]);
    expect(stationTickets([moved.body,ready],'waiter')[0]).toBe(ready);
    for (const status of ['accepted','preparing','ready','served']) {
      const changed = await patchStatus(orderId,status);
      expect(changed.body.status).toBe(status);
    }
    const register = () => call<{orders: OrderView[]}>(boardRoute, `/api/v1/biz/venues/${VENUE}/orders/board`, {
      as:'manager',params:{venueId:VENUE},headers:{'x-ordery-now':AFTERNOON},
    });
    // Five hours later the served ticket is still due. Settlement releases it.
    expect((await register()).body.orders.some(o=>o.id===orderId)).toBe(true);
    const paid=await call<OrderView>(markPaidRoute, `/api/v1/biz/orders/${orderId}/mark-paid`, {
      method:'POST',as:'manager',params:{orderId},
    });
    expect(paid.body.paymentStatus).toBe('paid');
    expect((await register()).body.orders.some(o=>o.id===orderId)).toBe(false);
  });
});

describe('pricing (pure)', () => {
  const item: CatalogItem = {
    id: 'i1',
    name: { fr: 'Latte' },
    priceMillimes: 6000,
    available: true,
    menuActiveFrom: null,
    menuActiveTo: null,
    variants: [{ id: 'v1', name: 'Grand', priceMillimes: 7500 }],
    options: [
      { id: 'o1', group: 'Lait', name: 'Avoine', extraMillimes: 1000, maxSelectable: 1 },
      { id: 'o2', group: 'Lait', name: 'Amande', extraMillimes: 1000, maxSelectable: 1 },
      { id: 'o3', group: 'Sirop', name: 'Vanille', extraMillimes: 500, maxSelectable: 2 },
      { id: 'o4', group: 'Sirop', name: 'Caramel', extraMillimes: 500, maxSelectable: 2 },
    ],
  };
  const catalog = new Map([[item.id, item]]);
  const now = new Date(MORNING);

  it('adds variant price and option extras, in integer millimes', () => {
    const priced = priceOrder(catalog, [{ itemId: 'i1', variantId: 'v1', optionIds: ['o1', 'o3', 'o4'], qty: 3 }], now);
    expect(priced.lines[0]?.unitMillimes).toBe(7500 + 1000 + 500 + 500);
    expect(priced.totalMillimes).toBe(9500 * 3);
    expect(priced.lines[0]?.nameSnapshot).toBe('Latte (Grand)');
    expect(Number.isInteger(priced.totalMillimes)).toBe(true);
  });

  it('snapshots the names in every menu language and the option ids', () => {
    const translated: CatalogItem = {
      ...item,
      name: { fr: 'Latte', ar: 'لاتيه' },
      variants: [{ id: 'v1', name: 'Grand', nameAr: 'كبير', nameEn: 'Large', priceMillimes: 7500 }],
      options: [{ ...item.options[0]!, nameAr: 'شوفان', groupEn: 'Milk' }],
    };
    const line = priceOrder(new Map([['i1', translated]]), [{ itemId: 'i1', variantId: 'v1', optionIds: ['o1'], qty: 1 }], now).lines[0]!;
    // No English item name: the French one, with the English size.
    expect(line.nameTranslations).toEqual({ fr: 'Latte (Grand)', ar: 'لاتيه (كبير)', en: 'Latte (Large)' });
    expect(line.options).toEqual([
      { optionId: 'o1', group: 'Lait', groupEn: 'Milk', name: 'Avoine', nameAr: 'شوفان', extraMillimes: 1000 },
    ]);
    const plain = priceOrder(catalog, [{ itemId: 'i1', variantId: 'v1', optionIds: [], qty: 1 }], now).lines[0]!;
    expect(plain.nameTranslations).toEqual({ fr: 'Latte (Grand)' });
  });

  it('enforces the max per option group, variants and option ownership', () => {
    expect(() => priceOrder(catalog, [{ itemId: 'i1', variantId: 'v1', optionIds: ['o1', 'o2'], qty: 1 }], now)).toThrow(/At most 1/);
    expect(() => priceOrder(catalog, [{ itemId: 'i1', optionIds: [], qty: 1 }], now)).toThrow();
    expect(() => priceOrder(catalog, [{ itemId: 'i1', variantId: 'v1', optionIds: ['zz'], qty: 1 }], now)).toThrow();
    expect(() => priceOrder(catalog, [{ itemId: 'i1', variantId: 'v1', optionIds: ['o3', 'o3'], qty: 1 }], now)).toThrow();
  });
});

describe('order again (pure)', () => {
  const base: CatalogItem = {
    id: 'i1',
    name: { fr: 'Latte', en: 'Latte' },
    priceMillimes: 6000,
    available: true,
    menuActiveFrom: null,
    menuActiveTo: null,
    variants: [{ id: 'v1', name: 'Grand', nameEn: 'Large', priceMillimes: 7500 }],
    options: [
      { id: 'o1', group: 'Lait', name: 'Avoine', extraMillimes: 1000, maxSelectable: 1 },
      { id: 'o3', group: 'Sirop', name: 'Vanille', extraMillimes: 500, maxSelectable: 2 },
    ],
  };
  const past = {
    itemId: 'i1',
    variantId: 'v1',
    nameSnapshot: 'Latte (Grand)',
    nameTranslations: { fr: 'Latte (Grand)', en: 'Latte (Large)' },
    options: [
      { optionId: 'o1', group: 'Lait', name: 'Avoine', extraMillimes: 1000 },
      { optionId: 'o3', group: 'Sirop', name: 'Vanille', extraMillimes: 500 },
    ],
    unitMillimes: 9000,
    qty: 2,
    note: null,
  };
  const now = new Date(AFTERNOON);
  const plan = (item: CatalogItem | null, lines = [past]) => planReorder(lines, new Map(item ? [['i1', item]] : []), now);

  it('repeats an unchanged order as it was', () => {
    const { lines, changes } = plan(base);
    expect(changes).toEqual([]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ itemId: 'i1', variant: { id: 'v1', nameEn: 'Large' }, unitMillimes: 9000, qty: 2 });
    expect(lines[0]?.options.map((o) => o.id)).toEqual(['o1', 'o3']);
  });

  it('drops what cannot be ordered and says why', () => {
    expect(plan(null)).toMatchObject({ lines: [], changes: [{ code: 'removed', item: { en: 'Latte (Large)' } }] });
    expect(plan({ ...base, available: false })).toMatchObject({ lines: [], changes: [{ code: 'sold_out' }] });
    expect(plan({ ...base, menuActiveFrom: '07:00', menuActiveTo: '11:00' })).toMatchObject({
      lines: [],
      changes: [{ code: 'menu_not_active', activeFrom: '07:00', activeTo: '11:00' }],
    });
    // The size was deleted: the foreign key is now null.
    expect(plan({ ...base, variants: [{ id: 'v2', name: 'Petit', priceMillimes: 6000 }] }, [{ ...past, variantId: null as never }])).toMatchObject({
      lines: [],
      changes: [{ code: 'variant_gone' }],
    });
  });

  it('re-prices, keeps the remaining options and never mistakes a missing option for a price change', () => {
    const dearer = plan({ ...base, variants: [{ ...base.variants[0]!, priceMillimes: 8000 }] });
    expect(dearer.lines[0]?.unitMillimes).toBe(9500);
    expect(dearer.changes).toEqual([
      { code: 'price_changed', item: { fr: 'Latte (Grand)', en: 'Latte (Large)' }, fromMillimes: 9000, toMillimes: 9500 },
    ]);
    const noOat = plan({ ...base, options: [base.options[1]!] });
    expect(noOat.lines[0]).toMatchObject({ unitMillimes: 8000, options: [{ id: 'o3' }] });
    expect(noOat.changes.map((c) => c.code)).toEqual(['option_removed']);
  });

  it('matches the options of older orders by name and merges lines that became identical', () => {
    const old = { ...past, options: past.options.map(({ optionId: _, ...o }) => o) as never };
    expect(plan(base, [old]).lines[0]?.options.map((o) => o.id)).toEqual(['o1', 'o3']);
    const { lines } = plan({ ...base, options: [base.options[1]!] }, [past, { ...past, options: [past.options[1]!], unitMillimes: 8000, qty: 1 }]);
    expect(lines).toHaveLength(1);
    expect(lines[0]?.qty).toBe(3);
  });

  it('explains every change in the customer language', () => {
    const change = { code: 'price_changed' as const, item: { fr: 'Latte', ar: 'لاتيه' }, fromMillimes: 4500, toMillimes: 5000 };
    expect(reorderChangeText(change, 'fr')).toBe('Latte : 5,000 DT au lieu de 4,500 DT');
    expect(reorderChangeText(change, 'ar')).toContain('لاتيه');
    expect(reorderChangeText({ code: 'menu_not_active', item: { fr: 'Pancakes' }, activeFrom: '07:00', activeTo: '12:00' }, 'en')).toBe(
      'Pancakes is served from 07:00 to 12:00',
    );
  });
});

describe('GET /orders/:id/reorder', () => {
  const again = (orderId: string, token?: string, at = MORNING) =>
    call<ReorderResponse & ErrorBody>(reorderRoute, `/api/v1/orders/${orderId}/reorder${token ? `?token=${token}` : ''}`, {
      params: { orderId },
      headers: { 'x-ordery-now': at },
    });

  it('returns lines that POST /orders accepts, with today’s prices', async () => {
    const first = await place();
    expect(first.status).toBe(201);
    expect(first.body.items[0]?.nameTranslations?.ar).toBeTruthy();
    expect(first.body.items[0]?.options[0]?.optionId).toBe(CAPPUCCINO.optionIds[0]);
    expect((await again(first.body.id)).status).toBe(404); // the guest token is required

    const same = await again(first.body.id, first.body.accessToken);
    expect(same.status).toBe(200);
    expect(same.body.changes).toEqual([]);
    expect(same.body.venue.slug).toBe(SEED_MAIN_VENUE.slug);

    const before = await prisma.menuItem.findUniqueOrThrow({ where: { id: EXPRESS.itemId } });
    await prisma.menuItem.update({ where: { id: EXPRESS.itemId }, data: { priceMillimes: before.priceMillimes + 200 } });
    try {
      const res = await again(first.body.id, first.body.accessToken);
      expect(res.body.changes).toMatchObject([
        { code: 'price_changed', fromMillimes: before.priceMillimes, toMillimes: before.priceMillimes + 200 },
      ]);
      const second = await place({
        body: {
          items: res.body.lines.map((l) => ({
            itemId: l.itemId,
            variantId: l.variant?.id ?? null,
            optionIds: l.options.map((o) => o.id),
            qty: l.qty,
            note: l.note,
          })),
        },
      });
      expect(second.status).toBe(201);
      expect(second.body.totalMillimes).toBe(first.body.totalMillimes + 200);
    } finally {
      await prisma.menuItem.update({ where: { id: EXPRESS.itemId }, data: { priceMillimes: before.priceMillimes } });
    }
  });
});

describe('POST /orders', () => {
  it('recomputes every price server-side and ignores client prices', async () => {
    const res = await place({
      body: {
        totalMillimes: 1,
        items: [{ ...CAPPUCCINO, unitMillimes: 1, priceMillimes: 1 }, { ...EXPRESS, priceMillimes: 1 }],
      },
    });
    expect(res.status).toBe(201);
    // (6,900 + 1,000 + 800) × 2 + 2,800
    expect(res.body.totalMillimes).toBe(8700 * 2 + 2800);
    expect(res.body.items[0]?.unitMillimes).toBe(8700);
    expect(res.body.items[0]?.options.map((o) => o.group)).toEqual(['Lait', 'Suppléments']);
    expect(res.body.table?.label).toBe('T1');
    expect(res.body.status).toBe('pending');
    expect(res.body.accessToken).toBeTruthy();
    expect(res.body.paymentId).toBeTruthy();
    const payment = await prisma.payment.findUniqueOrThrow({ where: { id: res.body.paymentId! } });
    expect(payment).toMatchObject({ purpose: 'order', provider: 'cash', status: 'pending', amountMillimes: 20200 });
    const stored = await prisma.order.findUniqueOrThrow({ where: { id: res.body.id }, include: { items: true } });
    expect(stored.totalMillimes).toBe(20200);
    expect(stored.guestPhone).toBe('+21622123456');
    // `trackEvent` is fire-and-forget: wait for the write.
    let analytics = null;
    for (let i = 0; i < 40 && !analytics; i += 1) {
      analytics = await prisma.analyticsEvent.findFirst({
        where: { venueId: VENUE, type: 'order_placed', meta: { path: ['orderId'], equals: res.body.id } },
      });
      if (!analytics) await new Promise((r) => setTimeout(r, 50));
    }
    expect(analytics?.source).toBe('qr');
  });

  it('rejects a variant or option of another item and too many options in a group', async () => {
    const wrongVariant = await place({ body: { items: [{ ...CAPPUCCINO, variantId: 'seed_var_01_latte_2' }] } });
    expect(wrongVariant.status).toBe(422);
    const wrongOption = await place({ body: { items: [{ ...CAPPUCCINO, optionIds: ['seed_opt_01_latte_1'] }] } });
    expect(wrongOption.status).toBe(422);
    const tooMany = await place({
      body: { items: [{ ...CAPPUCCINO, optionIds: ['seed_opt_01_cappuccino_1', 'seed_opt_01_cappuccino_2'] }] },
    });
    expect(tooMany.status).toBe(422);
    expect(tooMany.body.error.details?.group).toBe('Lait');
    const missingVariant = await place({ body: { items: [{ itemId: CAPPUCCINO.itemId, qty: 1 }] } });
    expect(missingVariant.status).toBe(422);
  });

  it('refuses items of other venues, sold-out items and items outside their menu window', async () => {
    const other = await place({ body: { items: [{ itemId: 'seed_item_02_fondant', qty: 1 }, EXPRESS] } });
    expect(other.status).toBe(409);
    expect(other.body.error.code).toBe('ITEM_UNAVAILABLE');

    await prisma.menuItem.update({ where: { id: 'seed_item_01_americano' }, data: { available: false } });
    const soldOut = await place({ body: { items: [{ itemId: 'seed_item_01_americano', qty: 2 }] } });
    await prisma.menuItem.update({ where: { id: 'seed_item_01_americano' }, data: { available: true } });
    expect(soldOut.status).toBe(409);
    expect(soldOut.body.error.details?.reason).toBe('sold_out');

    const breakfastLate = await place({ at: AFTERNOON, body: { items: [{ itemId: 'seed_item_01_pancakes', qty: 1 }] } });
    expect(breakfastLate.status).toBe(409);
    expect(breakfastLate.body.error.details?.reason).toBe('menu_not_active');
    const breakfastOk = await place({ body: { items: [{ itemId: 'seed_item_01_pancakes', qty: 1 }] } });
    expect(breakfastOk.status).toBe(201);
  });

  it('validates the guest, the table, the hours and the minimum order', async () => {
    const table = await place({ body: { guestName: undefined, guestPhone: undefined } });
    expect(table.status).toBe(201);
    expect(table.body.table?.label).toBe('T1');
    expect(table.body.accessToken).toBeTruthy();
    expect(await prisma.order.findUniqueOrThrow({ where: { id: table.body.id } })).toMatchObject({
      guestName: null, guestPhone: null, userId: null,
    });
    const noName = await place({ body: { type: 'pickup', guestName: null } });
    expect(noName.status).toBe(422);
    const noPhone = await place({ body: { type: 'pickup', guestPhone: null } });
    expect(noPhone.status).toBe(422);
    const badPhone = await place({ body: { guestPhone: '+33 6 12 34 56 78' } });
    expect(badPhone.status).toBe(422);
    const venueQr = await place({ body: { qrToken: SEED_MAIN_VENUE.qrToken } });
    expect(venueQr.status).toBe(400);
    expect(venueQr.body.error.details?.reason).toBe('table_required');
    const closed = await place({ at: LATE });
    expect(closed.status).toBe(409);
    expect(closed.body.error.code).toBe('VENUE_CLOSED');
    const tooSmall = await place({ body: { items: [{ itemId: 'seed_item_01_the_menthe', qty: 1 }] } });
    expect(tooSmall.status).toBe(400);
    expect(tooSmall.body.error.details?.reason).toBe('min_order');
    const freeVenue = await place({
      body: { venueId: 'seed_venue_26', type: 'pickup', qrToken: null, items: [{ itemId: 'seed_item_26_express', qty: 2 }] },
    });
    expect(freeVenue.status).toBe(409);
    expect(freeVenue.body.error.code).toBe('ORDERING_DISABLED');
  });

  it('checks pickup times against the prep time and the opening hours', async () => {
    const tooEarly = await place({
      body: { type: 'pickup', qrToken: null, pickupAt: new Date(Date.parse(MORNING) + 5 * 60_000).toISOString() },
    });
    expect(tooEarly.status).toBe(422);
    const closedThen = await place({
      body: { type: 'pickup', qrToken: null, pickupAt: '2026-11-18T22:45:00.000Z' },
    });
    expect(closedThen.status).toBe(409);
    const ok = await place({
      body: { type: 'pickup', qrToken: null, pickupAt: new Date(Date.parse(MORNING) + 30 * 60_000).toISOString() },
    });
    expect(ok.status).toBe(201);
    expect(ok.body.table).toBeNull();
    expect(ok.body.pickupAt).toBe(new Date(Date.parse(MORNING) + 30 * 60_000).toISOString());
  });

  it('is idempotent with an Idempotency-Key', async () => {
    const key = newKey();
    const first = await place({ headers: { 'idempotency-key': key } });
    const second = await place({ headers: { 'idempotency-key': key } });
    expect(first.status).toBe(201);
    expect(second.body.id).toBe(first.body.id);
    expect(second.body.accessToken).toBe(first.body.accessToken);
    const count = await prisma.order.count({ where: { idempotencyKey: { startsWith: `${VENUE}:${key}:` } } });
    expect(count).toBe(1);
    const bodyKey = newKey();
    const [a, b] = await Promise.all([place({ body: { idempotencyKey: bodyKey } }), place({ body: { idempotencyKey: bodyKey } })]);
    expect(a.body.id).toBe(b.body.id);
  });

  it('links signed-in customers and lists their orders', async () => {
    const res = await place({ as: 'customer', body: { type: 'pickup', qrToken: null } });
    expect(res.status).toBe(201);
    expect(res.body.customerName).toBeTruthy();
    const mine = await call<{ items: OrderView[] }>(myOrdersRoute, '/api/v1/me/orders', { as: 'customer' });
    expect(mine.status).toBe(200);
    expect(mine.body.items.some((o) => o.id === res.body.id)).toBe(true);
  });
});

describe('order access', () => {
  it('lets the guest token, the customer and the staff read an order, nobody else', async () => {
    const order = (await place()).body;
    const path = `/api/v1/orders/${order.id}`;
    const params = { orderId: order.id };
    expect((await call(getRoute, path, { params })).status).toBe(404);
    expect((await call(getRoute, `${path}?token=wrong-token-value`, { params })).status).toBe(404);
    expect((await call(getRoute, path, { params, as: 'customer' })).status).toBe(404);
    expect((await call(getRoute, path, { params, as: 'owner2' })).status).toBe(404);
    const guest = await call<OrderView>(getRoute, `${path}?token=${order.accessToken}`, { params });
    expect(guest.status).toBe(200);
    expect(guest.body.accessToken).toBeUndefined();
    expect(guest.body.customerPhone).toBeUndefined();
    const viaHeader = await call(getRoute, path, { params, headers: { 'x-access-token': order.accessToken! } });
    expect(viaHeader.status).toBe(200);
    const staff = await call<OrderView>(getRoute, path, { params, as: 'waiter' });
    expect(staff.status).toBe(200);
    expect(staff.body.customerPhone).toBe('+21622123456');
  });

  it('streams the current state first over SSE', async () => {
    const order = (await place()).body;
    const controller = new AbortController();
    const request = new Request(`${ORIGIN}/api/v1/orders/${order.id}/stream?token=${order.accessToken}`, {
      signal: controller.signal,
    });
    const response = await streamRoute(request, { params: Promise.resolve({ orderId: order.id }) });
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    const reader = response.body!.getReader();
    let text = '';
    while (!text.includes('event: order.updated')) {
      const chunk = await reader.read();
      if (chunk.done) break;
      text += new TextDecoder().decode(chunk.value);
    }
    controller.abort();
    expect(text).toContain('"status":"pending"');
  });

  it('lets the guest cancel only while pending', async () => {
    const order = (await place()).body;
    const cancelled = await call<OrderView>(cancelRoute, `/api/v1/orders/${order.id}/cancel?token=${order.accessToken}`, {
      method: 'POST',
      params: { orderId: order.id },
    });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.status).toBe('cancelled');
    const payment = await prisma.payment.findFirstOrThrow({ where: { refId: order.id } });
    expect(payment.status).toBe('cancelled');

    const other = (await place()).body;
    await patchStatus(other.id, 'accepted');
    const late = await call<ErrorBody>(cancelRoute, `/api/v1/orders/${other.id}/cancel?token=${other.accessToken}`, {
      method: 'POST',
      params: { orderId: other.id },
    });
    expect(late.status).toBe(409);
  });
});

describe('order board', () => {
  it('follows the transition map and publishes every change on SSE', async () => {
    const order = (await place()).body;
    const customerEvents: SseEvent[] = [];
    const boardEvents: SseEvent[] = [];
    const off1 = subscribe(channels.order(order.id), (e) => customerEvents.push(e));
    const off2 = subscribe(channels.venueOrders(VENUE), (e) => boardEvents.push(e));
    try {
      const invalid = await patchStatus(order.id, 'served');
      expect(invalid.status).toBe(409);
      expect(invalid.body.error.code).toBe('INVALID_TRANSITION');
      expect((await patchStatus(order.id, 'accepted', 'editor')).status).toBe(403);
      expect((await patchStatus(order.id, 'accepted', 'owner2')).status).toBe(404);

      for (const status of ['accepted', 'preparing', 'ready', 'served'] as const) {
        const res = await patchStatus(order.id, status);
        expect(res.status).toBe(200);
        expect(res.body.status).toBe(status);
      }
      const statuses = customerEvents.map((e) => (e.data as { order: OrderView }).order.status);
      expect(statuses).toEqual(['accepted', 'preparing', 'ready', 'served']);
      expect(boardEvents.filter((e) => e.event === 'order.updated').length).toBeGreaterThanOrEqual(4);
      // The customer channel never carries the phone number.
      expect(JSON.stringify(customerEvents)).not.toContain('+21622123456');
    } finally {
      off1();
      off2();
    }
    const stored = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(stored.acceptedAt).not.toBeNull();
    expect(stored.readyAt).not.toBeNull();
    expect(stored.closedAt).not.toBeNull();
  });

  it('requires a reason to reject and notifies signed-in customers', async () => {
    const order = (await place({ as: 'customer', body: { type: 'pickup', qrToken: null } })).body;
    expect((await patchStatus(order.id, 'rejected')).status).toBe(422);
    const rejected = await patchStatus(order.id, 'rejected', 'manager', 'Cuisine fermée');
    expect(rejected.status).toBe(200);
    expect(rejected.body.rejectReason).toBe('Cuisine fermée');
    const notification = await prisma.notification.findFirst({
      where: { type: 'order_status', payload: { path: ['orderId'], equals: order.id } },
    });
    expect(notification).not.toBeNull();
  });

  it('marks a line unavailable: new total, item sold out, payment adjusted', async () => {
    const order = (await place()).body;
    const line = order.items.find((i) => i.itemId === EXPRESS.itemId)!;
    const res = await call<OrderView>(unavailableRoute, `/api/v1/biz/orders/${order.id}/items/${line.id}/unavailable`, {
      method: 'POST',
      as: 'waiter',
      params: { orderId: order.id, orderItemId: line.id },
      body: {},
    });
    expect(res.status).toBe(200);
    expect(res.body.totalMillimes).toBe(17400);
    expect(res.body.items.find((i) => i.id === line.id)?.unavailable).toBe(true);
    const item = await prisma.menuItem.findUniqueOrThrow({ where: { id: EXPRESS.itemId } });
    expect(item.available).toBe(false);
    const payment = await prisma.payment.findFirstOrThrow({ where: { refId: order.id } });
    expect(payment.amountMillimes).toBe(17400);
    await prisma.menuItem.update({ where: { id: EXPRESS.itemId }, data: { available: true } });
  });

  it('confirms cash payments at the counter', async () => {
    const order = (await place()).body;
    const res = await call<OrderView>(markPaidRoute, `/api/v1/biz/orders/${order.id}/mark-paid`, {
      method: 'POST',
      as: 'waiter',
      params: { orderId: order.id },
    });
    expect(res.status).toBe(200);
    expect(res.body.paymentStatus).toBe('paid');
    const payment = await prisma.payment.findFirstOrThrow({ where: { refId: order.id } });
    expect(payment.status).toBe('paid');
  });

  it('opens one Konnect page per app order, returning to the app with the id and token filled in', async () => {
    const order = (
      await place({
        body: { paymentMethod: 'konnect', returnUrl: 'ordery://order/{orderId}?t={accessToken}' },
      })
    ).body;
    const returnUrl = `ordery://order/${order.id}?t=${encodeURIComponent(order.accessToken!)}`;
    const stored = await prisma.payment.findUniqueOrThrow({ where: { id: order.paymentId! } });
    expect(stored.meta).toMatchObject({ returnUrl });

    // "Pay now" on the order page asks with the same return page.
    const again = await call<{ paymentUrl: string | null }>(
      initRoute,
      `/api/v1/payments/${order.paymentId}/init?token=${encodeURIComponent(order.accessToken!)}`,
      {
        method: 'POST',
        body: { returnUrl },
        params: { id: order.paymentId! },
        headers: { 'x-ordery-now': MORNING },
      },
    );
    expect(again.status).toBe(200);
    expect(again.body.paymentUrl).toBe(order.paymentUrl);
  });

  it('shows Konnect orders on the board only once paid', async () => {
    const order = (await place({ body: { paymentMethod: 'konnect' } })).body;
    expect(order.paymentUrl).toContain('/dev/konnect/');
    const board = async () =>
      (
        await call<{ orders: OrderView[] }>(boardRoute, `/api/v1/biz/venues/${VENUE}/orders/board`, {
          as: 'waiter',
          params: { venueId: VENUE },
          headers: { 'x-ordery-now': MORNING },
        })
      ).body.orders;
    expect((await board()).some((o) => o.id === order.id)).toBe(false);
    const events: SseEvent[] = [];
    const off = subscribe(channels.venueOrders(VENUE), (e) => events.push(e));
    await settlePayment(order.paymentId!, 'paid');
    off();
    expect(events.some((e) => e.event === 'order.created')).toBe(true);
    const onBoard = (await board()).find((o) => o.id === order.id);
    expect(onBoard?.paymentStatus).toBe('paid');

    const failed = (await place({ body: { paymentMethod: 'konnect' } })).body;
    await settlePayment(failed.paymentId!, 'failed');
    const stored = await prisma.order.findUniqueOrThrow({ where: { id: failed.id } });
    expect(stored).toMatchObject({ status: 'cancelled', paymentStatus: 'failed' });
  });

  it('serves history with filters and a CSV export (manager / owner only)', async () => {
    const history = await call<{ items: OrderView[]; nextCursor: string | null; summary: { count: number } }>(
      historyRoute,
      `/api/v1/biz/venues/${VENUE}/orders?status=served&limit=5`,
      { as: 'waiter', params: { venueId: VENUE } },
    );
    expect(history.status).toBe(200);
    expect(history.body.items.every((o) => o.status === 'served')).toBe(true);
    if (history.body.nextCursor) {
      const next = await call<{ items: OrderView[] }>(
        historyRoute,
        `/api/v1/biz/venues/${VENUE}/orders?status=served&limit=5&cursor=${history.body.nextCursor}`,
        { as: 'waiter', params: { venueId: VENUE } },
      );
      expect(next.body.items[0]?.id).not.toBe(history.body.items[0]?.id);
    }
    const forbidden = await call(exportRoute, `/api/v1/biz/venues/${VENUE}/orders/export`, {
      as: 'waiter',
      params: { venueId: VENUE },
    });
    expect(forbidden.status).toBe(403);
    const request = new Request(`${ORIGIN}/api/v1/biz/venues/${VENUE}/orders/export?type=dine_in`, {
      headers: { authorization: `Bearer ${await (await import('./helpers')).tokenFor('owner1')}` },
    });
    const csv = await exportRoute(request, { params: Promise.resolve({ venueId: VENUE }) });
    expect(csv.status).toBe(200);
    expect(csv.headers.get('content-type')).toContain('text/csv');
    const text = await csv.text();
    expect(text.split('\r\n').length).toBeGreaterThan(2);
  });
});

describe('service requests', () => {
  it('creates, dedupes, shows on the board and gets acknowledged', async () => {
    const events: SseEvent[] = [];
    const off = subscribe(channels.venueOrders(VENUE), (e) => events.push(e));
    const first = await call<{ id: string; status: string }>(serviceRoute, '/api/v1/service-requests', {
      method: 'POST',
      body: { qrToken: SEED_MAIN_VENUE.tableT2.qrToken, type: 'bill', paymentPreference: 'card' },
    });
    const again = await call<{ id: string }>(serviceRoute, '/api/v1/service-requests', {
      method: 'POST',
      body: { qrToken: SEED_MAIN_VENUE.tableT2.qrToken, type: 'bill' },
    });
    off();
    expect(first.status).toBe(201);
    expect(again.body.id).toBe(first.body.id);
    expect(events.filter((e) => e.event === 'service.created')).toHaveLength(1);

    const venueQr = await call<ErrorBody>(serviceRoute, '/api/v1/service-requests', {
      method: 'POST',
      body: { qrToken: SEED_MAIN_VENUE.qrToken, type: 'call_waiter' },
    });
    expect(venueQr.status).toBe(400);

    const board = await call<{ serviceRequests: { id: string; status: string }[] }>(
      boardRoute,
      `/api/v1/biz/venues/${VENUE}/orders/board`,
      { as: 'waiter', params: { venueId: VENUE } },
    );
    expect(board.body.serviceRequests.some((r) => r.id === first.body.id && r.status === 'open')).toBe(true);

    expect(
      (await call(ackRoute, `/api/v1/biz/service-requests/${first.body.id}`, {
        method: 'PATCH',
        as: 'owner2',
        params: { requestId: first.body.id },
        body: { status: 'acknowledged' },
      })).status,
    ).toBe(404);
    const ack = await call<{ status: string }>(ackRoute, `/api/v1/biz/service-requests/${first.body.id}`, {
      method: 'PATCH',
      as: 'waiter',
      params: { requestId: first.body.id },
      body: { status: 'acknowledged' },
    });
    expect(ack.body.status).toBe('acknowledged');
  });
});

describe('online payment that cannot start', () => {
  /** A gateway that refuses every new payment page. */
  class DownKonnect extends KonnectProvider {
    override async init(): Promise<never> {
      throw new ApiError('PAYMENT_FAILED', 'The payment gateway is unreachable', { status: 502 });
    }
  }

  it('closes the order, and the retry (same key) with cash is a new cash order', async () => {
    const key = newKey();
    setPaymentProvider('konnect', new DownKonnect());
    let failed;
    try {
      failed = await place({ headers: { 'idempotency-key': key }, body: { paymentMethod: 'konnect', note: key } });
    } finally {
      setPaymentProvider('konnect', null);
    }
    expect(failed.status).toBe(502);
    expect(failed.body.error.code).toBe('PAYMENT_FAILED');
    // The order the venue never saw is closed and its key released.
    const orphan = await prisma.order.findFirstOrThrow({ where: { venueId: VENUE, note: key } });
    expect(orphan).toMatchObject({ status: 'cancelled', paymentStatus: 'cancelled', idempotencyKey: null });
    expect((await prisma.payment.findFirstOrThrow({ where: { refId: orphan.id } })).status).toBe('cancelled');
    expect(await prisma.order.count({ where: { idempotencyKey: { startsWith: `${VENUE}:${key}:` } } })).toBe(0);

    // Same key, same cart, the gateway is back: a new order, not the closed one.
    const retry = await place({ headers: { 'idempotency-key': key }, body: { paymentMethod: 'konnect', note: key } });
    expect(retry.status).toBe(201);
    expect(retry.body.status).toBe('pending');
    expect(retry.body.paymentUrl).toBeTruthy();

    // Same key but paying cash: never answered with the Konnect order.
    const cash = await place({ headers: { 'idempotency-key': key }, body: { paymentMethod: 'cash' } });
    expect(cash.status).toBe(201);
    expect(cash.body.id).not.toBe(retry.body.id);
    expect(cash.body.paymentMethod).toBe('cash');
    // …and a changed cart is a new order too.
    const other = await place({ headers: { 'idempotency-key': key }, body: { paymentMethod: 'cash', items: [{ ...EXPRESS, qty: 2 }] } });
    expect(other.status).toBe(201);
    expect(other.body.id).not.toBe(cash.body.id);
    expect(other.body.totalMillimes).toBe(5600);
  });

  it('a replay opens the payment page when the first attempt never got that far', async () => {
    const key = newKey();
    const first = (await place({ headers: { 'idempotency-key': key }, body: { paymentMethod: 'konnect' } })).body;
    await prisma.payment.update({ where: { id: first.paymentId! }, data: { paymentUrl: null, providerRef: null } });
    const again = await place({ headers: { 'idempotency-key': key }, body: { paymentMethod: 'konnect' } });
    expect(again.body.id).toBe(first.id);
    expect(again.body.paymentUrl).toContain('/dev/konnect/');
  });
});

describe('guest tracker payment state', () => {
  it('keeps the payment page link in the first stream event for the guest, not for staff', async () => {
    const order = (await place({ body: { paymentMethod: 'konnect' } })).body;
    const firstEvent = async (request: Request) => {
      const response = await streamRoute(request, { params: Promise.resolve({ orderId: order.id }) });
      const reader = response.body!.getReader();
      let text = '';
      while (!text.includes('\n\n') || !text.includes('event: order.updated')) {
        const chunk = await reader.read();
        if (chunk.done) break;
        text += new TextDecoder().decode(chunk.value);
      }
      const data = text.split('\n').find((l) => l.startsWith('data: {'))!;
      return (JSON.parse(data.slice(6)) as { order: OrderView }).order;
    };
    const guestAbort = new AbortController();
    const guest = await firstEvent(
      new Request(`${ORIGIN}/api/v1/orders/${order.id}/stream?token=${order.accessToken}`, { signal: guestAbort.signal }),
    );
    guestAbort.abort();
    expect(guest.paymentUrl).toBe(order.paymentUrl);
    expect(guest.paymentStatus).toBe('pending');
  });
});

describe('scheduled pickup and menu time windows', () => {
  const PANCAKES = [{ itemId: 'seed_item_01_pancakes', qty: 1 }];

  it('checks the menu window at the pickup time, not at the time of ordering', async () => {
    // 11:00, breakfast is on, but the pickup is at 16:00 when it is over.
    const tooLate = await place({ body: { type: 'pickup', qrToken: null, pickupAt: AFTERNOON, items: PANCAKES } });
    expect(tooLate.status).toBe(409);
    expect(tooLate.body.error.details?.reason).toBe('menu_not_active');
    // 16:00, breakfast is over, but the pickup is tomorrow at 11:00.
    const tomorrow = await place({
      at: AFTERNOON,
      body: { type: 'pickup', qrToken: null, pickupAt: '2026-11-19T10:00:00.000Z', items: PANCAKES },
    });
    expect(tomorrow.status).toBe(201);
  });
});

describe('payment received after the order was cancelled', () => {
  it('is recorded as owed back, shown to the admin, audited and notified', async () => {
    const order = (await place({ body: { paymentMethod: 'konnect' } })).body;
    const cancelled = await call<OrderView>(cancelRoute, `/api/v1/orders/${order.id}/cancel?token=${order.accessToken}`, {
      method: 'POST',
      params: { orderId: order.id },
    });
    expect(cancelled.body.status).toBe('cancelled');
    const before = await adminDashboard(new Date(MORNING));

    // The hosted page was still open and the guest paid on it.
    const late = await settlePayment(order.paymentId!, 'paid', { late: true });
    expect(late.changed).toBe(false);
    expect(late.payment).toMatchObject({ status: 'paid', refundedMillimes: order.totalMillimes });
    expect(late.payment.meta).toMatchObject({ refundDue: { reason: 'paid_after_cancel' } });
    const stored = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(stored).toMatchObject({ status: 'cancelled', paymentStatus: 'paid', refundDueMillimes: order.totalMillimes });

    const due = await listRefundsDue();
    expect(due.find((p) => p.id === order.paymentId)).toMatchObject({ amountMillimes: order.totalMillimes, purpose: 'order' });
    const after = await adminDashboard(new Date(MORNING));
    expect(after.queues.refundsDue).toBe(before.queues.refundsDue + 1);
    // Money owed back is not revenue.
    expect(after.revenueByPurpose.order).toBe(before.revenueByPurpose.order);
    expect(
      await prisma.auditLog.count({ where: { action: 'payment.refund_due', entity: 'payment', entityId: order.paymentId! } }),
    ).toBe(1);
    const admin = await prisma.user.findFirstOrThrow({ where: { role: 'admin' } });
    const notes = await prisma.notification.findMany({ where: { userId: admin.id, type: 'system' } });
    expect(notes.some((n) => (n.payload as { titleKey?: string }).titleKey === 'notifications.refundDue')).toBe(true);

    // A second webhook changes nothing.
    await settlePayment(order.paymentId!, 'paid');
    expect(await prisma.auditLog.count({ where: { action: 'payment.refund_due', entityId: order.paymentId! } })).toBe(1);

    const forbidden = await call(refundRoute, `/api/v1/admin/payments/${order.paymentId}/refund`, {
      method: 'POST',
      as: 'owner1',
      params: { paymentId: order.paymentId! },
      body: {},
    });
    expect(forbidden.status).toBe(403);
    const refunded = await call(refundRoute, `/api/v1/admin/payments/${order.paymentId}/refund`, {
      method: 'POST',
      as: 'admin',
      params: { paymentId: order.paymentId! },
      body: {},
    });
    expect(refunded.status).toBe(200);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: order.paymentId! } })).status).toBe('refunded');
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).paymentStatus).toBe('refunded');
    expect((await listRefundsDue()).some((p) => p.id === order.paymentId)).toBe(false);
  });
});

describe('lines marked unavailable at the same time', () => {
  it('counts both in the new total and the pending payment', async () => {
    const AMERICANO = { itemId: 'seed_item_01_americano', qty: 1 };
    for (let round = 0; round < 3; round += 1) {
      const order = (await place({ body: { items: [CAPPUCCINO, EXPRESS, AMERICANO] } })).body;
      const express = order.items.find((i) => i.itemId === EXPRESS.itemId)!;
      const americano = order.items.find((i) => i.itemId === AMERICANO.itemId)!;
      const strike = (lineId: string, as: UserKey) =>
        call<OrderView>(unavailableRoute, `/api/v1/biz/orders/${order.id}/items/${lineId}/unavailable`, {
          method: 'POST',
          as,
          params: { orderId: order.id, orderItemId: lineId },
          body: { soldOut: false },
        });
      const [a, b] = await Promise.all([strike(express.id, 'waiter'), strike(americano.id, 'manager')]);
      expect(a.status).toBe(200);
      expect(b.status).toBe(200);
      const stored = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
      expect(stored.totalMillimes).toBe(17400);
      const payment = await prisma.payment.findFirstOrThrow({ where: { refId: order.id } });
      expect(payment.amountMillimes).toBe(17400);
    }
  });
});

describe('order rate limit', () => {
  it('counts guests per table inside one IP, and cancellations apart', async () => {
    process.env.RATE_LIMIT_DISABLED = '';
    setRateLimiter(new MemoryRateLimiter());
    try {
      const from = (qrToken: string) =>
        place({ at: LATE, headers: { 'x-forwarded-for': '203.0.113.77' }, body: { qrToken } });
      // The venue is closed at that hour: every attempt is refused, and still counted.
      for (let i = 0; i < 12; i += 1) expect((await from(T1)).status).toBe(409);
      const blocked = await from(T1);
      expect(blocked.status).toBe(429);
      expect(blocked.body.error.code).toBe('RATE_LIMITED');
      // Another table behind the same Wi-Fi is not affected…
      expect((await from(SEED_MAIN_VENUE.tableT2.qrToken)).status).toBe(409);
      // …nor is cancelling an order.
      const cancel = await call<ErrorBody>(cancelRoute, '/api/v1/orders/unknown_order_id/cancel', {
        method: 'POST',
        params: { orderId: 'unknown_order_id' },
        headers: { 'x-forwarded-for': '203.0.113.77' },
      });
      expect(cancel.status).toBe(404);
    } finally {
      setRateLimiter(null);
      process.env.RATE_LIMIT_DISABLED = '1';
    }
  });
});
