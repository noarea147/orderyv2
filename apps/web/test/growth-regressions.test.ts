/**
 * Regression tests of the dashboard / growth / physical menu / admin review: admin plugin endpoints
 * closed, no free month on a scheduled downgrade, boost cap across scopes and late payments, inline
 * banners shown, one payment per physical menu, sold-out reset, layout cutoff, one scan per visit.
 */
import { randomBytes } from 'node:crypto';
import { prisma, type Prisma } from '@ordery/db';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { overdueOrders } from '@/app/dashboard/orders/_components/alerts';
import { PATCH as adminPatchPhysical } from '@/app/api/v1/admin/physical-orders/[orderId]/route';
import { GET as authGet, POST as authPost } from '@/app/api/v1/auth/[...all]/route';
import { POST as quoteRoute } from '@/app/api/v1/biz/boosts/quote/route';
import { PATCH as patchItem } from '@/app/api/v1/biz/items/[itemId]/route';
import { PATCH as patchAvailability } from '@/app/api/v1/biz/items/[itemId]/availability/route';
import { POST as approveRoute } from '@/app/api/v1/biz/physical-menu/[orderId]/approve/route';
import { POST as payRoute } from '@/app/api/v1/biz/physical-menu/[orderId]/pay/route';
import { POST as proofRoute } from '@/app/api/v1/biz/physical-menu/[orderId]/proof/route';
import { PUT as putPhysical } from '@/app/api/v1/biz/physical-menu/[orderId]/route';
import { GET as swapGuideRoute } from '@/app/api/v1/biz/physical-menu/[orderId]/swap-guide/route';
import { POST as createPhysical } from '@/app/api/v1/biz/physical-menu/route';
import { GET as subscriptionRoute, POST as changePlanRoute } from '@/app/api/v1/biz/subscription/route';
import { POST as renewRoute } from '@/app/api/v1/biz/subscription/renew/route';
import { GET as homeRoute } from '@/app/api/v1/home/route';
import { GET as venuesRoute } from '@/app/api/v1/venues/route';
import { QR_SCAN_COOKIE, QR_SCAN_HEADER } from '@/i18n/config';
import { middleware } from '@/middleware';
import { route } from '@/server/api';
import { ADMIN_PLUGIN_PATHS } from '@/server/auth/auth';
import { prorationCredit, runSubscriptionRenewals } from '@/server/billing/service';
import { runDailyAvailabilityReset } from '@/server/biz/jobs';
import { activatePaidBoost, boostPayment } from '@/server/boosts/service';
import { settlePayment } from '@/server/payments';
import { bearer, newOwner, type TestOwner } from './biz-helpers';
import { call, ORIGIN, tokenFor } from './helpers';

const DAY = 86_400_000;
const MINUTE = 60_000;
const T0 = new Date('2026-11-18T09:00:00.000Z');
const at = (d: Date) => ({ 'x-ordery-now': d.toISOString() });
const after = (d: Date, ms: number) => new Date(d.getTime() + ms);

describe('admin plugin endpoints and impersonated sessions', () => {
  it('does not serve any endpoint of the Better Auth admin plugin, even to an admin', async () => {
    expect(ADMIN_PLUGIN_PATHS).toEqual(
      expect.arrayContaining([
        '/admin/impersonate-user',
        '/admin/set-role',
        '/admin/ban-user',
        '/admin/remove-user',
        '/admin/set-user-password',
        '/admin/revoke-user-sessions',
      ]),
    );
    const authorization = `Bearer ${await tokenFor('admin')}`;
    const owner = await prisma.user.findFirstOrThrow({ where: { email: 'owner3@ordery.local' } });
    for (const path of ADMIN_PLUGIN_PATHS) {
      for (const suffix of ['', '/']) {
        const url = `${ORIGIN}/api/v1/auth${path}${suffix}`;
        const post = await authPost(
          new Request(url, {
            method: 'POST',
            headers: { authorization, origin: ORIGIN, 'content-type': 'application/json' },
            body: JSON.stringify({ userId: owner.id, role: 'admin' }),
          }),
        );
        expect(post.status, `POST ${path}${suffix}`).toBe(404);
        expect((await authGet(new Request(url, { headers: { authorization } }))).status, `GET ${path}${suffix}`).toBe(404);
      }
    }
    const session = await authGet(new Request(`${ORIGIN}/api/v1/auth/get-session`, { headers: { authorization } }));
    expect(session.status).toBe(200);
    expect(await prisma.session.count({ where: { impersonatedBy: { not: null } } })).toBe(0);
  });

  it('route() keeps an impersonated session read-only', async () => {
    const [admin, owner] = await Promise.all([
      prisma.user.findFirstOrThrow({ where: { email: 'admin@ordery.local' } }),
      prisma.user.findFirstOrThrow({ where: { email: 'owner3@ordery.local' } }),
    ]);
    const token = randomBytes(24).toString('hex');
    const session = await prisma.session.create({
      data: { token, userId: owner.id, expiresAt: after(new Date(), DAY), impersonatedBy: admin.id },
    });
    const probe = route({ auth: 'user', handler: ({ user }) => ({ id: user.id }) });
    const as = bearer(token);
    const read = await call<{ id: string }>(probe, '/api/v1/x', as());
    expect(read.status).toBe(200);
    expect(read.body.id).toBe(owner.id);
    for (const method of ['POST', 'PATCH', 'PUT', 'DELETE']) {
      expect((await call(probe, '/api/v1/x', as({ method }))).status, method).toBe(403);
    }
    await prisma.session.delete({ where: { id: session.id } });
  });
});

describe('subscriptions are never extended for free', () => {
  let owner: TestOwner;
  const periodEnd = new Date('2026-11-18T08:00:00.000Z');
  const plan = (code: 'free' | 'pro' | 'premium') => prisma.plan.findUniqueOrThrow({ where: { code } });
  const sub = () => prisma.subscription.findUniqueOrThrow({ where: { businessId: owner.businessId }, include: { plan: true } });

  async function reset(status: 'active' | 'past_due') {
    const premium = await plan('premium');
    const data = {
      planId: premium.id,
      status,
      currentPeriodStart: after(periodEnd, -30 * DAY),
      currentPeriodEnd: periodEnd,
      pendingPlanCode: null,
      cancelAtPeriodEnd: false,
    };
    await prisma.business.update({ where: { id: owner.businessId }, data: { planId: premium.id } });
    await prisma.subscription.upsert({
      where: { businessId: owner.businessId },
      create: { businessId: owner.businessId, ...data },
      update: data,
    });
    await prisma.payment.deleteMany({ where: { purpose: 'subscription', businessId: owner.businessId } });
  }

  beforeAll(async () => {
    owner = await newOwner('premium', 'Café Abonné');
  });

  it('a scheduled downgrade to a paid plan starts past due, and its payment opens the month', async () => {
    await reset('active');
    const scheduled = await call<{ action: string }>(
      changePlanRoute,
      '/api/v1/biz/subscription',
      owner.as({ method: 'POST', headers: at(after(periodEnd, -10 * DAY)), body: { plan: 'pro' } }),
    );
    expect(scheduled.body.action).toBe('scheduled');

    await runSubscriptionRenewals(after(periodEnd, 60 * MINUTE));
    const switched = await sub();
    expect(switched.plan.code).toBe('pro');
    expect(switched.status).toBe('past_due');
    expect(switched.pendingPlanCode).toBeNull();
    expect(switched.currentPeriodEnd).toEqual(periodEnd);

    const overview = await call<{ plan: { code: string }; subscription: { renewalDue: boolean; graceEndsAt: string } }>(
      subscriptionRoute,
      '/api/v1/biz/subscription',
      owner.as({ headers: at(T0) }),
    );
    expect(overview.body.plan.code).toBe('pro');
    expect(overview.body.subscription.renewalDue).toBe(true);
    expect(overview.body.subscription.graceEndsAt).toBe(after(periodEnd, 7 * DAY).toISOString());

    const payment = await call<{ id: string; amountMillimes: number }>(
      renewRoute,
      '/api/v1/biz/subscription/renew',
      owner.as({ method: 'POST', headers: at(T0), body: {} }),
    );
    expect(payment.body.amountMillimes).toBe((await plan('pro')).priceMillimesMonthly);
    await settlePayment(payment.body.id, 'paid', { test: true });
    expect((await sub()).status).toBe('active');
  });

  it('unpaid, it falls back to free after the grace period', async () => {
    await reset('active');
    await prisma.subscription.update({ where: { businessId: owner.businessId }, data: { pendingPlanCode: 'pro' } });
    await runSubscriptionRenewals(after(periodEnd, 60 * MINUTE));
    await runSubscriptionRenewals(after(periodEnd, 7 * DAY + MINUTE));
    expect((await sub()).plan.code).toBe('free');
  });

  it('past due → cheaper paid plan is charged, not switched for free', async () => {
    await reset('past_due');
    const res = await call<{ action: string; amountMillimes: number; payment: { id: string } }>(
      changePlanRoute,
      '/api/v1/biz/subscription',
      owner.as({ method: 'POST', headers: at(T0), body: { plan: 'pro' } }),
    );
    expect(res.body.action).toBe('payment');
    expect(res.body.amountMillimes).toBe((await plan('pro')).priceMillimesMonthly);
    expect((await sub()).plan.code).toBe('premium');
    await settlePayment(res.body.payment.id, 'paid', { test: true });
    const changed = await sub();
    expect(changed.plan.code).toBe('pro');
    expect(changed.status).toBe('active');
  });

  it('credits all the prepaid time after an early renewal', () => {
    // Renewed on day 25 of 30: the stored period starts in 5 days and lasts 30 more.
    const prepaid = { status: 'active', currentPeriodStart: after(T0, 5 * DAY), currentPeriodEnd: after(T0, 35 * DAY) };
    expect(prorationCredit(prepaid, 39_000, T0)).toBe(45_500);
    const running = { status: 'active', currentPeriodStart: after(T0, -15 * DAY), currentPeriodEnd: after(T0, 15 * DAY) };
    expect(prorationCredit(running, 39_000, T0)).toBe(19_500);
    expect(prorationCredit({ ...running, status: 'past_due' }, 39_000, T0)).toBe(0);
  });
});

describe('boost cap: shared by the scopes shown together, and enforced at payment', () => {
  const GOV = 'kef'; // nothing is seeded there
  let venueIds: string[] = [];
  let owner: TestOwner;

  beforeAll(async () => {
    owner = await newOwner('pro', 'Café du Kef');
    await prisma.venue.update({
      where: { id: owner.venueId },
      data: { governorate: GOV, city: 'Le Kef', neighborhood: 'Médina', status: 'published', publishedAt: T0 },
    });
    const base = await prisma.venue.findUniqueOrThrow({ where: { id: owner.venueId } });
    venueIds = [];
    for (let i = 0; i < 10; i += 1) {
      const v = await prisma.venue.create({
        data: {
          businessId: base.businessId,
          slug: `kef-boost-${i}-${randomBytes(3).toString('hex')}`,
          name: `Kef ${i}`,
          types: ['cafe'],
          governorate: GOV,
          city: 'Le Kef',
          neighborhood: 'Médina',
          address: 'Le Kef',
          lat: 36.17 + i / 1000,
          lng: 8.7,
          qrToken: randomBytes(16).toString('base64url'),
          status: 'published',
        } as Prisma.VenueUncheckedCreateInput,
      });
      venueIds.push(v.id);
    }
  });
  afterAll(async () => {
    await prisma.boost.deleteMany({ where: { governorate: GOV } });
    await prisma.venue.deleteMany({ where: { id: { in: venueIds } } });
    await prisma.venue.update({ where: { id: owner.venueId }, data: { status: 'draft' } });
  });

  const book = (
    venueId: string,
    over: Partial<Prisma.BoostUncheckedCreateInput> & { hood?: string | null } = {},
  ) => {
    const { hood = null, ...data } = over;
    const startsAt = (data.startsAt as Date | undefined) ?? T0;
    return prisma.boost.create({
      data: {
        venueId,
        type: 'top_search',
        scopeKind: hood ? 'neighborhood' : 'governorate',
        governorate: GOV,
        neighborhood: hood,
        scopeKey: hood ? `hood:${GOV}:${hood.toLowerCase()}` : `gov:${GOV}`,
        endsAt: after(startsAt, 7 * DAY),
        durationDays: 7,
        priceMillimes: 24_000,
        status: 'active',
        createdAt: T0,
        ...data,
        startsAt,
      },
    });
  };
  const quote = (scope: Record<string, unknown>) =>
    call<{ available: boolean; concurrent: number; nextAvailableStart: string }>(
      quoteRoute,
      '/api/v1/biz/boosts/quote',
      owner.as({
        method: 'POST',
        headers: at(T0),
        body: { venueId: owner.venueId, type: 'top_search', durationDays: 7, scope: { governorate: GOV, ...scope } },
      }),
    );

  it('counts governorate and neighborhood boosts together', async () => {
    await book(venueIds[0]!);
    await book(venueIds[1]!, { hood: 'Centre', startsAt: after(T0, -DAY) });
    const centre = await quote({ kind: 'neighborhood', neighborhood: 'Centre' });
    expect(centre.body).toMatchObject({ available: false, concurrent: 2, nextAvailableStart: after(T0, 6 * DAY).toISOString() });
    const other = await quote({ kind: 'neighborhood', neighborhood: 'Barnoussa' });
    expect(other.body).toMatchObject({ available: true, concurrent: 1 });
    const wide = await quote({ kind: 'governorate' });
    expect(wide.body.available).toBe(false); // full for viewers of "Centre"
    await prisma.boost.deleteMany({ where: { governorate: GOV } });
  });

  it('shows every boost sold for the area on the home feed', async () => {
    for (const [i, id] of venueIds.entries()) await book(id, { type: 'featured_home', hood: i < 5 ? null : 'Médina' });
    const home = await call<{ featured: { id: string; sponsored: boolean }[] }>(
      homeRoute,
      `/api/v1/home?${new URLSearchParams({ governorate: GOV, neighborhood: 'Médina' })}`,
      { headers: at(after(T0, DAY)) },
    );
    expect(home.body.featured.map((c) => c.id).sort()).toEqual([...venueIds].sort());
    expect(home.body.featured.every((c) => c.sponsored)).toBe(true);
    await prisma.boost.deleteMany({ where: { governorate: GOV } });
  });

  it('a payment after the hold does not exceed the cap: refused at checkout, else scheduled later', async () => {
    const late = await book(venueIds[0]!, { status: 'pending_payment' });
    const retryAt = after(T0, 45 * MINUTE);
    expect((await boostPayment(late.id, owner.userId, retryAt)).status).toBe('pending'); // still free
    await book(venueIds[1]!, { startsAt: after(T0, 31 * MINUTE) });
    const last = await book(venueIds[2]!, { startsAt: after(T0, 32 * MINUTE) });
    await prisma.boost.update({ where: { id: last.id }, data: { endsAt: after(T0, 3 * DAY) } });
    await expect(boostPayment(late.id, owner.userId, retryAt)).rejects.toMatchObject({
      code: 'BOOST_CAP_REACHED',
      details: { nextAvailableStart: after(T0, 3 * DAY).toISOString() },
    });
    // Paid anyway on the page opened before: the full duration runs from the next free slot.
    await activatePaidBoost(late.id, retryAt);
    const boost = await prisma.boost.findUniqueOrThrow({ where: { id: late.id } });
    expect(boost).toMatchObject({ status: 'active', startsAt: after(T0, 3 * DAY), endsAt: after(T0, 10 * DAY) });
    await prisma.boost.deleteMany({ where: { governorate: GOV } });
  });

  it('paid within the hold: starts at payment, or keeps the window it reserved', async () => {
    const a = await book(venueIds[0]!, { status: 'pending_payment' });
    await activatePaidBoost(a.id, after(T0, 10 * MINUTE));
    expect((await prisma.boost.findUniqueOrThrow({ where: { id: a.id } })).startsAt).toEqual(after(T0, 10 * MINUTE));
    await prisma.boost.deleteMany({ where: { governorate: GOV } });

    const b = await book(venueIds[0]!, { status: 'pending_payment' });
    // Two others booked right after b's window: shifting it by 10 minutes would overlap both.
    await book(venueIds[1]!, { startsAt: after(T0, 7 * DAY) });
    await book(venueIds[2]!, { startsAt: after(T0, 7 * DAY) });
    await activatePaidBoost(b.id, after(T0, 10 * MINUTE));
    expect((await prisma.boost.findUniqueOrThrow({ where: { id: b.id } })).startsAt).toEqual(T0);
  });
});

describe('search_inline banners', () => {
  it('come with the first page of a list search of their area, labelled, and count impressions', async () => {
    const image = { thumb: '/uploads/test/b-200.webp', card: '/uploads/test/b-600.webp', full: '/uploads/test/b-1400.webp' };
    const banner = await prisma.banner.create({
      data: {
        venueId: 'seed_venue_28',
        image,
        targetUrl: 'https://example.com/promo',
        placement: 'search_inline',
        scopeKind: 'governorate',
        governorate: 'sousse',
        scopeKey: 'gov:sousse',
        startsAt: after(T0, -DAY),
        endsAt: after(T0, DAY),
        priceMillimes: 8_000,
        status: 'active',
      },
    });
    type Body = { items: unknown[]; nextCursor: string | null; banner: { id: string; sponsored: boolean; targetUrl: string; targetVenueSlug: string | null } | null };
    const search = (query: Record<string, string>, when = T0) =>
      call<Body>(venuesRoute, `/api/v1/venues?${new URLSearchParams(query)}`, { headers: at(when) });
    const first = await search({ governorate: 'sousse', limit: '1' });
    expect(first.body.banner).toMatchObject({ id: banner.id, sponsored: true });
    // A campaign towards a URL must not be turned into a link to the advertiser's venue.
    expect(first.body.banner?.targetUrl).toBe('https://example.com/promo');
    expect(first.body.banner?.targetVenueSlug).toBeNull();
    await expect
      .poll(async () => (await prisma.banner.findUniqueOrThrow({ where: { id: banner.id } })).impressions)
      .toBe(1);

    if (first.body.nextCursor) {
      expect((await search({ governorate: 'sousse', limit: '1', cursor: first.body.nextCursor })).body.banner).toBeNull();
    }
    expect((await search({ governorate: 'ariana' })).body.banner).toBeNull();
    expect((await search({ bbox: '35,10,36.5,11' })).body.banner).toBeNull();
    expect((await search({ governorate: 'sousse' }, after(T0, 2 * DAY))).body.banner).toBeNull();
    await prisma.banner.delete({ where: { id: banner.id } });
  });
});

describe('physical menu: one payment, and no false "layout changed"', () => {
  let owner: TestOwner;
  let sectionId = '';
  let itemIds: string[] = [];
  const address = {
    recipientName: 'Sami Trabelsi',
    phone: '+216 98 111 222',
    governorate: 'tunis',
    city: 'La Marsa',
    address: '12 rue des Jasmins, La Marsa',
  };
  interface View {
    id: string;
    status: string;
    paymentStatus: string;
    paymentMethod: string;
    layoutChanged: boolean;
  }
  const config = (extra: Record<string, unknown> = {}) => ({
    venueId: owner.venueId,
    templateId: 'seed_template_wall_board_classic',
    size: 'A2',
    material: 'pvc_forex',
    quantity: 1,
    language: 'fr_ar',
    priceFormat: 'full',
    ...extra,
  });
  const addItem = async (fr: string, createdAt = new Date()) =>
    (await prisma.menuItem.create({ data: { sectionId, name: { fr }, priceMillimes: 4500, createdAt } })).id;

  beforeAll(async () => {
    owner = await newOwner('premium', 'Café Double Paiement');
    const menu = await prisma.menu.create({ data: { venueId: owner.venueId, name: 'Carte', isDefault: true } });
    sectionId = (await prisma.menuSection.create({ data: { menuId: menu.id, name: { fr: 'Boissons' } } })).id;
    itemIds = [await addItem('Express'), await addItem('Citronnade')];
  });

  async function approved(itemsIncluded: string[] = []): Promise<string> {
    const created = await call<View>(createPhysical, '/x', owner.as({ method: 'POST', body: config({ itemsIncluded }) }));
    const params = { orderId: created.body.id };
    expect((await call(proofRoute, '/x', owner.as({ method: 'POST', params }))).status).toBe(200);
    expect((await call(approveRoute, '/x', owner.as({ method: 'POST', params }))).status).toBe(200);
    return created.body.id;
  }
  const pay = (orderId: string, paymentMethod: 'cash' | 'konnect') =>
    call<{ order: View; payment: { id: string; provider: string } }>(
      payRoute,
      '/x',
      owner.as({ method: 'POST', params: { orderId }, body: { shippingAddress: address, paymentMethod } }),
    );
  const statuses = async (refId: string) =>
    Object.fromEntries(
      (await prisma.payment.findMany({ where: { purpose: 'physical_menu', refId } })).map((p) => [p.provider, p.status]),
    );

  it('switching from Konnect to cash closes the card payment', async () => {
    const orderId = await approved();
    const card = await pay(orderId, 'konnect');
    expect(card.status).toBe(200);
    const again = await pay(orderId, 'konnect');
    expect(again.body.payment.id).toBe(card.body.payment.id); // same method: reused, not closed
    const cash = await pay(orderId, 'cash');
    expect(cash.body.order).toMatchObject({ status: 'paid', paymentStatus: 'pending', paymentMethod: 'cash' });
    expect(await statuses(orderId)).toEqual({ konnect: 'cancelled', cash: 'pending' });

    // Finishing the old card page fulfils nothing, but the money is on record as owed back.
    const late = await settlePayment(card.body.payment.id, 'paid');
    expect(late.changed).toBe(false);
    expect(late.payment).toMatchObject({ status: 'paid', refundedMillimes: late.payment.amountMillimes });
    expect(late.payment.meta).toMatchObject({ refundDue: { reason: 'paid_after_cancel' } });
    expect(await prisma.physicalMenuOrder.findUniqueOrThrow({ where: { id: orderId } })).toMatchObject({
      paymentStatus: 'pending',
      paymentMethod: 'cash',
    });

    for (const status of ['in_production', 'shipped', 'delivered']) {
      const res = await call(adminPatchPhysical, '/x', { as: 'admin', method: 'PATCH', params: { orderId }, body: { status } });
      expect(res.status, status).toBe(200);
    }
    expect(await statuses(orderId)).toEqual({ konnect: 'paid', cash: 'paid' });
  });

  it('a card payment that still succeeds cancels the cash to collect', async () => {
    const orderId = await approved();
    await pay(orderId, 'cash');
    const order = await prisma.physicalMenuOrder.findUniqueOrThrow({ where: { id: orderId } });
    const card = await prisma.payment.create({
      data: { purpose: 'physical_menu', refId: orderId, provider: 'konnect', amountMillimes: order.priceMillimes, businessId: owner.businessId },
    });
    await settlePayment(card.id, 'paid');
    expect(await statuses(orderId)).toEqual({ konnect: 'paid', cash: 'cancelled' });
    const fresh = await prisma.physicalMenuOrder.findUniqueOrThrow({ where: { id: orderId } });
    expect(fresh).toMatchObject({ status: 'paid', paymentStatus: 'paid', paymentMethod: 'konnect' });
  });

  it('an item added to the draft period and left out is not a layout change; one added later is', async () => {
    const created = await call<View>(createPhysical, '/x', owner.as({ method: 'POST', body: config({ itemsIncluded: itemIds }) }));
    const params = { orderId: created.body.id };
    const matcha = await addItem('Matcha latte');
    await call(putPhysical, '/x', owner.as({ method: 'PUT', params, body: config({ itemsIncluded: itemIds }) }));
    await call(proofRoute, '/x', owner.as({ method: 'POST', params }));
    expect((await call(approveRoute, '/x', owner.as({ method: 'POST', params }))).status).toBe(200);
    expect((await pay(created.body.id, 'cash')).body.order.layoutChanged).toBe(false);

    const later = await addItem('Thé aux pignons', after(new Date(), MINUTE));
    const guide = await call<{ layoutChanged: boolean; layoutAdded: string[] }>(swapGuideRoute, '/x', owner.as({ params }));
    expect(guide.body.layoutAdded).toEqual(['Thé aux pignons']);
    await prisma.menuItem.deleteMany({ where: { id: { in: [matcha, later] } } });
  });

  it('midnight reset: editing a sold-out item does not keep it off the menu', async () => {
    await prisma.venue.update({ where: { id: owner.venueId }, data: { resetAvailabilityAtMidnight: true } });
    const itemId = itemIds[0]!;
    const params = { itemId };
    const monday = new Date('2026-11-16T15:00:00.000Z');
    const tuesday = new Date('2026-11-17T09:00:00.000Z');
    await call(patchAvailability, '/x', owner.as({ method: 'PATCH', params, headers: at(monday), body: { available: false } }));
    const edited = await call(
      patchItem,
      '/x',
      owner.as({ method: 'PATCH', params, headers: at(tuesday), body: { priceMillimes: 4800, available: false } }),
    );
    expect(edited.status).toBe(200);
    const item = () => prisma.menuItem.findUniqueOrThrow({ where: { id: itemId } });
    expect((await item()).soldOutAt).toEqual(monday);
    // Same day: stays sold out. After midnight in Tunis: back, although it was edited meanwhile.
    await runDailyAvailabilityReset(after(monday, 60 * MINUTE), { venueIds: [owner.venueId] });
    expect((await item()).available).toBe(false);
    await runDailyAvailabilityReset(tuesday, { venueIds: [owner.venueId] });
    expect(await item()).toMatchObject({ available: true, soldOutAt: null });
  });
});

describe('QR scans and order reminders', () => {
  const visit = (path: string, init: { cookie?: string; headers?: Record<string, string> } = {}) =>
    middleware(
      new NextRequest(`${ORIGIN}${path}`, { headers: { ...(init.cookie ? { cookie: init.cookie } : {}), ...init.headers } }),
    );
  const isScan = (res: Response) => res.headers.get(`x-middleware-request-${QR_SCAN_HEADER}`) === '1';

  it('only the first render of a visit is a scan', () => {
    const path = '/q/AbCdEfGhIjKlMnOpQrStUv';
    const first = visit(path);
    expect(isScan(first)).toBe(true);
    const cookie = first.cookies.get(QR_SCAN_COOKIE);
    expect(cookie).toMatchObject({ value: '1', path, maxAge: 1800 });
    expect(isScan(visit(path, { cookie: `${QR_SCAN_COOKIE}=1` }))).toBe(false);
    // Not forgeable, not set by order pages or prefetches.
    expect(isScan(visit(path, { cookie: `${QR_SCAN_COOKIE}=1`, headers: { [QR_SCAN_HEADER]: '1' } }))).toBe(false);
    expect(isScan(visit(`${path}/order/abc`))).toBe(false);
    const prefetch = visit(path, { headers: { 'next-router-prefetch': '1' } });
    expect(isScan(prefetch)).toBe(false);
    expect(prefetch.cookies.get(QR_SCAN_COOKIE)).toBeUndefined();
  });

  it('only orders pending for over a minute ring again', () => {
    const order = (status: string, ageMs: number) => ({ status, createdAt: after(T0, -ageMs).toISOString() });
    const orders = [order('pending', 59_000), order('pending', 60_000), order('accepted', 600_000)];
    expect(overdueOrders(orders, T0.getTime())).toEqual([orders[1]]);
  });
});
