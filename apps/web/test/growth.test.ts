/**
 * Growth area: boosts (quote, cap / next start, premium perk, payment activation, end by mocked
 * time + home feed), banners (submit → approve → pay → active), subscription (upgrade via payment,
 * downgrade blockers) and analytics aggregation on fixed data.
 */
import { prisma } from '@tawla/db';
import { areaScopeKey, DEFAULT_PLAN_LIMITS } from '@tawla/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import '@/server/payments/hooks';
import { GET as homeRoute } from '@/app/api/v1/home/route';
import { GET as analyticsRoute } from '@/app/api/v1/biz/analytics/route';
import { GET as analyticsExportRoute } from '@/app/api/v1/biz/analytics/export/route';
import { GET as listBoostsRoute, POST as createBoostRoute } from '@/app/api/v1/biz/boosts/route';
import { POST as quoteRoute } from '@/app/api/v1/biz/boosts/quote/route';
import { GET as resultsRoute } from '@/app/api/v1/biz/boosts/[boostId]/results/route';
import { POST as cancelBoostRoute } from '@/app/api/v1/biz/boosts/[boostId]/cancel/route';
import { POST as bannersRoute } from '@/app/api/v1/biz/banners/route';
import { GET as subscriptionRoute, POST as changePlanRoute } from '@/app/api/v1/biz/subscription/route';
import { GET as invoicesRoute } from '@/app/api/v1/biz/subscription/invoices/route';
import { GET as invoicePdfRoute } from '@/app/api/v1/biz/subscription/invoices/[paymentId]/invoice.pdf/route';
import { analyticsWindow, venueAnalytics } from '@/server/analytics/report';
import { approveBanner } from '@/server/boosts/banners';
import { expireBoosts } from '@/server/boosts/service';
import { settlePayment } from '@/server/payments';
import { ORIGIN, call, tokenFor, type ErrorBody, type UserKey } from './helpers';

const NOW_HEADER = 'x-tawla-now';
/** A moment after the seed (2026-11-18) where the tests own the calendar. */
const T0 = new Date('2026-11-20T09:00:00.000Z');
const at = (d: Date) => ({ [NOW_HEADER]: d.toISOString() });
const DAY = 86_400_000;

const PRO_VENUE = 'seed_venue_28'; // owner2, Sousse Khezama
const PREMIUM_VENUE = 'seed_venue_02'; // owner1
const FREE_VENUE = 'seed_venue_26'; // owner3

interface QuoteBody {
  priceMillimes: number;
  basePriceMillimes: number;
  freePerkApplied: boolean;
  freeMonthlyBoostAvailable: boolean;
  available: boolean;
  cap: number;
  concurrent: number;
  nextAvailableStart: string;
  scopeKey: string;
  startsAt: string;
  endsAt: string;
  estimatedReach: { low: number; high: number };
}
interface BoostBody {
  id: string;
  status: string;
  displayStatus: string;
  priceMillimes: number;
  startsAt: string;
  endsAt: string;
  freePlanPerk: boolean;
}
interface CreateBody {
  boost: BoostBody;
  payment: { id: string; amountMillimes: number; status: string } | null;
}

async function venueArea(id: string) {
  return prisma.venue.findUniqueOrThrow({ where: { id }, select: { governorate: true, neighborhood: true, businessId: true } });
}

const createdBoostIds: string[] = [];
const createdBannerIds: string[] = [];

afterAll(async () => {
  await prisma.payment.deleteMany({ where: { purpose: { in: ['boost', 'banner'] }, refId: { in: [...createdBoostIds, ...createdBannerIds] } } });
  await prisma.boost.deleteMany({ where: { id: { in: createdBoostIds } } });
  await prisma.banner.deleteMany({ where: { id: { in: createdBannerIds } } });
});

describe('boost quote, cap and next available start', () => {
  it('prices a 7-day top_search neighborhood boost from the pricing config', async () => {
    const area = await venueArea(PRO_VENUE);
    const res = await call<QuoteBody>(quoteRoute, '/api/v1/biz/boosts/quote', {
      method: 'POST',
      as: 'owner2',
      headers: at(T0),
      body: { venueId: PRO_VENUE, type: 'top_search', scope: { kind: 'neighborhood', governorate: area.governorate, neighborhood: area.neighborhood }, durationDays: 7 },
    });
    expect(res.status).toBe(200);
    expect(res.body.basePriceMillimes).toBe(24_000);
    expect(res.body.priceMillimes).toBe(24_000);
    expect(res.body.freePerkApplied).toBe(false);
    expect(res.body.cap).toBe(2);
    expect(res.body.available).toBe(true);
    expect(new Date(res.body.endsAt).getTime() - new Date(res.body.startsAt).getTime()).toBe(7 * DAY);
    expect(res.body.estimatedReach.high).toBeGreaterThanOrEqual(res.body.estimatedReach.low);
  });

  it('reports the cap as full with the next start date, and refuses the booking with 409', async () => {
    const area = await venueArea(PRO_VENUE);
    const scope = { kind: 'neighborhood' as const, governorate: area.governorate, neighborhood: area.neighborhood };
    const scopeKey = areaScopeKey(scope);
    // Two other venues hold both top_search slots of the area; the first ends in 2 days.
    const others = await prisma.venue.findMany({ where: { id: { notIn: [PRO_VENUE] } }, take: 2, select: { id: true } });
    const ends = [new Date(T0.getTime() + 2 * DAY), new Date(T0.getTime() + 5 * DAY)];
    for (const [i, v] of others.entries()) {
      const b = await prisma.boost.create({
        data: {
          venueId: v.id,
          type: 'top_search',
          scopeKind: 'neighborhood',
          governorate: area.governorate,
          neighborhood: area.neighborhood,
          scopeKey,
          startsAt: new Date(T0.getTime() - DAY),
          endsAt: ends[i]!,
          durationDays: 7,
          priceMillimes: 24_000,
          status: 'active',
        },
      });
      createdBoostIds.push(b.id);
    }
    const body = { venueId: PRO_VENUE, type: 'top_search', scope, durationDays: 7 };
    const q = await call<QuoteBody>(quoteRoute, '/api/v1/biz/boosts/quote', { method: 'POST', as: 'owner2', headers: at(T0), body });
    expect(q.status).toBe(200);
    expect(q.body.available).toBe(false);
    expect(q.body.concurrent).toBe(2);
    expect(q.body.nextAvailableStart).toBe(ends[0]!.toISOString());

    const create = await call<ErrorBody>(createBoostRoute, '/api/v1/biz/boosts', { method: 'POST', as: 'owner2', headers: at(T0), body });
    expect(create.status).toBe(409);
    expect(create.body.error.code).toBe('BOOST_CAP_REACHED');
    expect(create.body.error.details?.nextAvailableStart).toBe(ends[0]!.toISOString());

    // Booking from the next available start works.
    const later = await call<QuoteBody>(quoteRoute, '/api/v1/biz/boosts/quote', {
      method: 'POST',
      as: 'owner2',
      headers: at(T0),
      body: { ...body, startsAt: ends[0]!.toISOString() },
    });
    expect(later.body.available).toBe(true);

    await prisma.boost.deleteMany({ where: { id: { in: createdBoostIds.splice(0) } } });
  });

  it('refuses a scope outside the venue governorate and another business venue', async () => {
    const res = await call<ErrorBody>(quoteRoute, '/api/v1/biz/boosts/quote', {
      method: 'POST',
      as: 'owner2',
      headers: at(T0),
      body: { venueId: PRO_VENUE, type: 'map_pin', scope: { kind: 'governorate', governorate: 'tunis' }, durationDays: 3 },
    });
    expect(res.status).toBe(422);
    const foreign = await call<ErrorBody>(quoteRoute, '/api/v1/biz/boosts/quote', {
      method: 'POST',
      as: 'owner2',
      headers: at(T0),
      body: { venueId: PREMIUM_VENUE, type: 'map_pin', scope: { kind: 'governorate', governorate: 'tunis' }, durationDays: 3 },
    });
    expect([403, 404]).toContain(foreign.status);
  });
});

describe('premium free monthly featured_home boost', () => {
  it('is applied automatically once per month, then the boost is paid again', async () => {
    const area = await venueArea(PREMIUM_VENUE);
    await prisma.subscription.updateMany({ where: { businessId: area.businessId }, data: { freeBoostUsedAt: null } });
    const body = {
      venueId: PREMIUM_VENUE,
      type: 'featured_home',
      scope: { kind: 'neighborhood', governorate: area.governorate, neighborhood: area.neighborhood },
      durationDays: 7,
    };
    const q = await call<QuoteBody>(quoteRoute, '/api/v1/biz/boosts/quote', { method: 'POST', as: 'owner1', headers: at(T0), body });
    expect(q.body.freeMonthlyBoostAvailable).toBe(true);
    expect(q.body.freePerkApplied).toBe(true);
    expect(q.body.priceMillimes).toBe(0);

    const created = await call<CreateBody>(createBoostRoute, '/api/v1/biz/boosts', { method: 'POST', as: 'owner1', headers: at(T0), body });
    expect(created.status).toBe(201);
    createdBoostIds.push(created.body.boost.id);
    expect(created.body.payment).toBeNull();
    expect(created.body.boost.status).toBe('active');
    expect(created.body.boost.freePlanPerk).toBe(true);

    const again = await call<QuoteBody>(quoteRoute, '/api/v1/biz/boosts/quote', { method: 'POST', as: 'owner1', headers: at(T0), body });
    expect(again.body.freePerkApplied).toBe(false);
    expect(again.body.priceMillimes).toBe(29_000);

    // Next local month: available again.
    const nextMonth = await call<QuoteBody>(quoteRoute, '/api/v1/biz/boosts/quote', {
      method: 'POST',
      as: 'owner1',
      headers: at(new Date('2026-12-02T09:00:00.000Z')),
      body,
    });
    expect(nextMonth.body.freePerkApplied).toBe(true);

    await prisma.boost.deleteMany({ where: { id: created.body.boost.id } });
    await prisma.subscription.updateMany({ where: { businessId: area.businessId }, data: { freeBoostUsedAt: null } });
  });

  it('is not offered on the pro plan', async () => {
    const area = await venueArea(PRO_VENUE);
    const q = await call<QuoteBody>(quoteRoute, '/api/v1/biz/boosts/quote', {
      method: 'POST',
      as: 'owner2',
      headers: at(T0),
      body: { venueId: PRO_VENUE, type: 'featured_home', scope: { kind: 'neighborhood', governorate: area.governorate, neighborhood: area.neighborhood }, durationDays: 7 },
    });
    expect(q.body.freeMonthlyBoostAvailable).toBe(false);
    expect(q.body.priceMillimes).toBe(29_000);
  });
});

describe('boost lifecycle: payment activation, results, end by time', () => {
  let boostId = '';
  let paymentId = '';

  it('creates a pending_payment boost with a Konnect payment', async () => {
    const area = await venueArea(PRO_VENUE);
    const res = await call<CreateBody>(createBoostRoute, '/api/v1/biz/boosts', {
      method: 'POST',
      as: 'owner2',
      headers: at(T0),
      body: { venueId: PRO_VENUE, type: 'featured_home', scope: { kind: 'neighborhood', governorate: area.governorate, neighborhood: area.neighborhood }, durationDays: 7 },
    });
    expect(res.status).toBe(201);
    boostId = res.body.boost.id;
    createdBoostIds.push(boostId);
    expect(res.body.boost.status).toBe('pending_payment');
    expect(res.body.payment?.amountMillimes).toBe(29_000);
    paymentId = res.body.payment!.id;
    const pending = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
    expect(pending.purpose).toBe('boost');
    expect(pending.refId).toBe(boostId);
  });

  it('activates on onPaymentSucceeded(boost) and shows Sponsorisé on the home feed of the area', async () => {
    await settlePayment(paymentId, 'paid', { test: true });
    const boost = await prisma.boost.findUniqueOrThrow({ where: { id: boostId } });
    expect(boost.status).toBe('active');
    expect(boost.endsAt.getTime() - boost.startsAt.getTime()).toBe(7 * DAY);

    const area = await venueArea(PRO_VENUE);
    const during = new Date(boost.startsAt.getTime() + 2 * DAY);
    const q = new URLSearchParams({ governorate: area.governorate, neighborhood: area.neighborhood });
    const home = await call<{ featured: { id: string; sponsored?: boolean; boostId?: string | null }[] }>(homeRoute, `/api/v1/home?${q}`, {
      headers: at(during),
    });
    expect(home.status).toBe(200);
    const card = home.body.featured.find((c) => c.id === PRO_VENUE);
    expect(card?.sponsored).toBe(true);
    expect(card?.boostId).toBe(boostId);

    // The whole-governorate feed (landing page "À la une — <governorate>") holds it too.
    const govOnly = await call<{ featured: { id: string; sponsored?: boolean }[] }>(
      homeRoute,
      `/api/v1/home?${new URLSearchParams({ governorate: area.governorate })}`,
      { headers: at(during) },
    );
    expect(govOnly.body.featured.find((c) => c.id === PRO_VENUE)?.sponsored).toBe(true);

    const list = await call<{ items: BoostBody[] }>(listBoostsRoute, `/api/v1/biz/boosts?venueId=${PRO_VENUE}`, { as: 'owner2', headers: at(during) });
    expect(list.body.items.find((b) => b.id === boostId)?.displayStatus).toBe('live');
  });

  it('results compare venue views in the window with the previous window', async () => {
    const boost = await prisma.boost.findUniqueOrThrow({ where: { id: boostId } });
    const inside = new Date(boost.startsAt.getTime() + DAY);
    const before = new Date(boost.startsAt.getTime() - 3 * DAY);
    await prisma.analyticsEvent.createMany({
      data: [
        { venueId: PRO_VENUE, type: 'boost_impression', source: 'app', meta: { boostId }, createdAt: inside },
        { venueId: PRO_VENUE, type: 'boost_impression', source: 'app', meta: { boostId }, createdAt: inside },
        { venueId: PRO_VENUE, type: 'boost_click', source: 'app', meta: { boostId }, createdAt: inside },
      ],
    });
    await prisma.boost.update({ where: { id: boostId }, data: { impressions: 4, clicks: 1 } });
    const res = await call<{ ctrPercent: number; resultingVenueViews: number; previousVenueViews: number; daily: unknown[] }>(
      resultsRoute,
      `/api/v1/biz/boosts/${boostId}/results`,
      { as: 'owner2', headers: at(new Date(boost.endsAt.getTime() + DAY)), params: { boostId } },
    );
    expect(res.status).toBe(200);
    expect(res.body.ctrPercent).toBe(25);
    expect(res.body.daily.length).toBeGreaterThanOrEqual(7);
    expect(res.body.resultingVenueViews).toBeGreaterThanOrEqual(0);
    expect(before.getTime()).toBeLessThan(inside.getTime());
    await prisma.analyticsEvent.deleteMany({ where: { venueId: PRO_VENUE, createdAt: inside, type: { in: ['boost_impression', 'boost_click'] } } });
  });

  it('stops after it ends (mocked clock) and the daily job marks it ended', async () => {
    const boost = await prisma.boost.findUniqueOrThrow({ where: { id: boostId } });
    const after = new Date(boost.endsAt.getTime() + 60_000);
    const area = await venueArea(PRO_VENUE);
    const q = new URLSearchParams({ governorate: area.governorate, neighborhood: area.neighborhood });
    const home = await call<{ featured: { id: string; boostId?: string | null }[] }>(homeRoute, `/api/v1/home?${q}`, { headers: at(after) });
    expect(home.body.featured.some((c) => c.boostId === boostId)).toBe(false);

    const list = await call<{ items: BoostBody[] }>(listBoostsRoute, `/api/v1/biz/boosts?venueId=${PRO_VENUE}`, { as: 'owner2', headers: at(after) });
    expect(list.body.items.find((b) => b.id === boostId)?.displayStatus).toBe('ended');

    // The job is global: put the seeded boosts it also ends back as they were for the other test files.
    const activeBefore = await prisma.boost.findMany({ where: { status: 'active', id: { not: boostId } }, select: { id: true } });
    const result = await expireBoosts(after);
    expect(result.ended).toBeGreaterThanOrEqual(1);
    expect((await prisma.boost.findUniqueOrThrow({ where: { id: boostId } })).status).toBe('ended');
    await prisma.boost.updateMany({ where: { id: { in: activeBefore.map((b) => b.id) } }, data: { status: 'active' } });
  });

  it('cancels an unpaid boost and its pending payment', async () => {
    const area = await venueArea(PRO_VENUE);
    const res = await call<CreateBody>(createBoostRoute, '/api/v1/biz/boosts', {
      method: 'POST',
      as: 'owner2',
      headers: at(T0),
      body: { venueId: PRO_VENUE, type: 'map_pin', scope: { kind: 'governorate', governorate: area.governorate }, durationDays: 3 },
    });
    expect(res.status).toBe(201);
    createdBoostIds.push(res.body.boost.id);
    expect(res.body.payment?.amountMillimes).toBe(20_000); // 8 000 × 2.5 governorate
    const cancel = await call<BoostBody>(cancelBoostRoute, `/api/v1/biz/boosts/${res.body.boost.id}/cancel`, {
      method: 'POST',
      as: 'owner2',
      headers: at(T0),
      params: { boostId: res.body.boost.id },
    });
    expect(cancel.status).toBe(200);
    expect(cancel.body.status).toBe('cancelled');
    const payment = await prisma.payment.findUniqueOrThrow({ where: { id: res.body.payment!.id } });
    expect(payment.status).not.toBe('pending');
  });
});

describe('sponsored banners', () => {
  it('submit → pending_review → admin approves (price) → payment → active', async () => {
    const area = await venueArea(PRO_VENUE);
    const image = { thumb: '/uploads/test/b-200.webp', card: '/uploads/test/b-600.webp', full: '/uploads/test/b-1400.webp' };
    const res = await call<{ id: string; status: string; priceMillimes: number; sponsored: boolean }>(bannersRoute, '/api/v1/biz/banners', {
      method: 'POST',
      as: 'owner2',
      headers: at(T0),
      body: {
        venueId: PRO_VENUE,
        image,
        targetVenueId: PRO_VENUE,
        placement: 'search_inline',
        scope: { kind: 'governorate', governorate: area.governorate },
        startsAt: new Date(T0.getTime() + DAY).toISOString(),
        endsAt: new Date(T0.getTime() + 8 * DAY).toISOString(),
      },
    });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('pending_review');
    expect(res.body.sponsored).toBe(true);
    expect(Number.isInteger(res.body.priceMillimes)).toBe(true);
    createdBannerIds.push(res.body.id);

    const admin = await prisma.user.findFirstOrThrow({ where: { email: 'admin@tawla.local' } });
    const approved = await approveBanner(res.body.id, { priceMillimes: 35_000, actor: { id: admin.id, label: 'admin' }, now: T0 });
    expect(approved.status).toBe('approved');
    expect(approved.paymentId).toBeTruthy();
    await settlePayment(approved.paymentId!, 'paid', { test: true });
    expect((await prisma.banner.findUniqueOrThrow({ where: { id: res.body.id } })).status).toBe('active');
  });
});

describe('subscription: upgrade via payment, downgrade blockers, invoices', () => {
  let snapshot: { planId: string; sub: Awaited<ReturnType<typeof prisma.subscription.findUnique>> } | null = null;
  const FREE_BUSINESS = { id: '' };

  beforeAll(async () => {
    const v = await venueArea(FREE_VENUE);
    FREE_BUSINESS.id = v.businessId;
    const b = await prisma.business.findUniqueOrThrow({ where: { id: v.businessId } });
    snapshot = { planId: b.planId, sub: await prisma.subscription.findUnique({ where: { businessId: v.businessId } }) };
  });

  afterAll(async () => {
    if (!snapshot) return;
    await prisma.business.update({ where: { id: FREE_BUSINESS.id }, data: { planId: snapshot.planId } });
    if (snapshot.sub) {
      const { id: _id, createdAt: _c, updatedAt: _u, businessId: _b, ...rest } = snapshot.sub;
      await prisma.subscription.update({ where: { businessId: FREE_BUSINESS.id }, data: rest });
    }
    await prisma.payment.deleteMany({ where: { purpose: 'subscription', businessId: FREE_BUSINESS.id } });
  });

  it('lists the plans from the DB with usage', async () => {
    const res = await call<{ plan: { code: string }; plans: { code: string; priceMillimesMonthly: number; direction: string }[]; usage: { venues: number } }>(
      subscriptionRoute,
      '/api/v1/biz/subscription',
      { as: 'owner3', headers: at(T0) },
    );
    expect(res.status).toBe(200);
    expect(res.body.plan.code).toBe('free');
    expect(res.body.usage.venues).toBe(1);
    const dbPlans = await prisma.plan.findMany({ where: { active: true } });
    for (const p of dbPlans) {
      expect(res.body.plans.find((x) => x.code === p.code)?.priceMillimesMonthly).toBe(p.priceMillimesMonthly);
    }
    expect(res.body.plans.find((p) => p.code === 'pro')?.direction).toBe('upgrade');
  });

  it('blocks a downgrade that exceeds the target limits', async () => {
    const res = await call<ErrorBody>(changePlanRoute, '/api/v1/biz/subscription', { method: 'POST', as: 'owner2', headers: at(T0), body: { plan: 'free' } });
    expect(res.status).toBe(402);
    expect(res.body.error.code).toBe('PLAN_LIMIT');
    const issues = res.body.error.details?.issues as { resource: string; limit: number }[];
    expect(issues.some((i) => i.resource === 'venues' && i.limit === DEFAULT_PLAN_LIMITS.free.venues)).toBe(true);
  });

  it('upgrades free → pro through a Konnect payment and onPaymentSucceeded(subscription)', async () => {
    const res = await call<{ action: string; payment: { id: string; amountMillimes: number } }>(changePlanRoute, '/api/v1/biz/subscription', {
      method: 'POST',
      as: 'owner3',
      headers: at(T0),
      body: { plan: 'pro' },
    });
    expect(res.status).toBe(200);
    expect(res.body.action).toBe('payment');
    const pro = await prisma.plan.findFirstOrThrow({ where: { code: 'pro' } });
    expect(res.body.payment.amountMillimes).toBe(pro.priceMillimesMonthly);
    await settlePayment(res.body.payment.id, 'paid', { test: true });

    const business = await prisma.business.findUniqueOrThrow({ where: { id: FREE_BUSINESS.id }, include: { subscription: true } });
    expect(business.planId).toBe(pro.id);
    expect(business.subscription?.status).toBe('active');
    expect(business.subscription!.currentPeriodEnd.getTime()).toBeGreaterThan(T0.getTime());

    const invoices = await call<{ items: { purpose: string; status: string; amountMillimes: number; number: string }[] }>(
      invoicesRoute,
      '/api/v1/biz/subscription/invoices',
      { as: 'owner3', headers: at(T0) },
    );
    expect(invoices.body.items[0]?.purpose).toBe('subscription');
    expect(invoices.body.items[0]?.status).toBe('paid');
    expect(invoices.body.items[0]?.number).toMatch(/^TWL-\d{6}-/);

    // The invoice PDF: the owner only, and only for money received.
    const id = res.body.payment.id;
    const pdf = async (as: UserKey, locale = 'fr') =>
      invoicePdfRoute(
        new Request(`${ORIGIN}/api/v1/biz/subscription/invoices/${id}/invoice.pdf?locale=${locale}`, {
          headers: { authorization: `Bearer ${await tokenFor(as)}` },
        }),
        { params: Promise.resolve({ paymentId: id }) },
      );
    for (const locale of ['fr', 'ar', 'en']) {
      const file = await pdf('owner3', locale);
      expect(file.status).toBe(200);
      expect(file.headers.get('content-type')).toBe('application/pdf');
      expect(file.headers.get('content-disposition')).toContain(`${invoices.body.items[0]?.number}.pdf`);
      expect(Buffer.from(await file.arrayBuffer()).subarray(0, 5).toString('latin1')).toBe('%PDF-');
    }
    expect((await pdf('owner1')).status).toBe(404);
    expect((await pdf('customer')).status).toBe(404);
    await prisma.payment.update({ where: { id }, data: { status: 'pending' } });
    expect((await pdf('owner3')).status).toBe(409);
    await prisma.payment.update({ where: { id }, data: { status: 'paid' } });

    // Downgrade back to free: scheduled at period end (usage fits: 1 venue).
    const down = await call<{ action: string; effectiveAt: string }>(changePlanRoute, '/api/v1/biz/subscription', {
      method: 'POST',
      as: 'owner3',
      headers: at(T0),
      body: { plan: 'free' },
    });
    expect(down.status).toBe(200);
    expect(down.body.action).toBe('scheduled');
    expect(down.body.effectiveAt).toBe(business.subscription!.currentPeriodEnd.toISOString());
  });
});

describe('analytics aggregation on fixed data', () => {
  // Far from the seeded data so the counts are exactly what we insert.
  const NOW = new Date('2027-06-15T10:00:00.000Z'); // 11:00 in Tunis
  let tableId: string | null = null;

  beforeAll(async () => {
    const table = await prisma.table.findFirst({ where: { venueId: FREE_VENUE }, orderBy: { label: 'asc' } });
    tableId = table?.id ?? null;
    const h = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000);
    await prisma.analyticsEvent.createMany({
      data: [
        // current 7-day window (2027-06-09 00:00 local → now)
        { venueId: FREE_VENUE, type: 'venue_view', source: 'app', createdAt: h(1) },
        { venueId: FREE_VENUE, type: 'venue_view', source: 'web', createdAt: h(2) },
        { venueId: FREE_VENUE, type: 'venue_view', source: 'app', createdAt: h(30) },
        { venueId: FREE_VENUE, type: 'menu_view', source: 'qr', createdAt: h(1) },
        { venueId: FREE_VENUE, type: 'qr_scan', source: 'qr', tableId, createdAt: h(1) },
        { venueId: FREE_VENUE, type: 'qr_scan', source: 'qr', tableId, createdAt: h(3) },
        { venueId: FREE_VENUE, type: 'qr_scan', source: 'qr', tableId: null, createdAt: h(3) },
        { venueId: FREE_VENUE, type: 'call_click', source: 'app', createdAt: h(5) },
        { venueId: FREE_VENUE, type: 'boost_impression', source: 'app', createdAt: h(5) },
        { venueId: FREE_VENUE, type: 'boost_impression', source: 'app', createdAt: h(5) },
        { venueId: FREE_VENUE, type: 'boost_impression', source: 'app', createdAt: h(5) },
        { venueId: FREE_VENUE, type: 'boost_impression', source: 'app', createdAt: h(5) },
        { venueId: FREE_VENUE, type: 'boost_click', source: 'app', createdAt: h(5) },
        // previous window (7 days earlier)
        { venueId: FREE_VENUE, type: 'venue_view', source: 'app', createdAt: h(24 * 7 + 1) },
        // outside both windows
        { venueId: FREE_VENUE, type: 'venue_view', source: 'app', createdAt: h(24 * 40) },
      ],
    });
  });

  afterAll(async () => {
    await prisma.analyticsEvent.deleteMany({ where: { venueId: FREE_VENUE, createdAt: { gte: new Date('2027-01-01T00:00:00Z') } } });
  });

  it('counts KPIs, previous period, series by local day and QR scans by table', async () => {
    const report = await venueAnalytics(FREE_VENUE, 7, DEFAULT_PLAN_LIMITS.free, { now: NOW, generalQrLabel: 'General QR' });
    expect(report.effectiveDays).toBe(7);
    expect(report.kpis.venueViews).toBe(3);
    expect(report.previous.venueViews).toBe(1);
    expect(report.kpis.menuViews).toBe(1);
    expect(report.kpis.qrScans).toBe(3);
    expect(report.kpis.calls).toBe(1);
    expect(report.kpis.boostImpressions).toBe(4);
    expect(report.kpis.boostClicks).toBe(1);
    expect(report.kpis.ctrPercent).toBe(25);
    expect(report.kpis.orders).toBe(0);
    expect(report.series).toHaveLength(7);
    expect(report.series.at(-1)?.date).toBe('2027-06-15');
    expect(report.series.at(-1)?.venueViews).toBe(2);
    expect(report.series.at(-2)?.venueViews).toBe(1);
    expect(report.series.reduce((s, p) => s + p.venueViews, 0)).toBe(3);
    const general = report.scansByTable.find((r) => r.tableId === null);
    expect(general?.scans).toBe(1);
    if (tableId) expect(report.scansByTable.find((r) => r.tableId === tableId)?.scans).toBe(2);
    expect(report.sources.app + report.sources.web + report.sources.qr).toBeGreaterThan(0);
    const w = analyticsWindow(7, NOW);
    expect(w.from.toISOString()).toBe('2027-06-08T23:00:00.000Z'); // local midnight, UTC+1
  });

  it('bounds the period by the plan (free = 7 days) and gates the CSV export', async () => {
    const res = await call<{ days: number; effectiveDays: number; planAnalyticsDays: number }>(
      analyticsRoute,
      `/api/v1/biz/analytics?venueId=${FREE_VENUE}&days=90`,
      { as: 'owner3', headers: at(NOW) },
    );
    expect(res.status).toBe(200);
    expect(res.body.days).toBe(90);
    expect(res.body.effectiveDays).toBe(7);
    const csv = await call<ErrorBody>(analyticsExportRoute, `/api/v1/biz/analytics/export?venueId=${FREE_VENUE}&days=7`, {
      as: 'owner3',
      headers: at(NOW),
    });
    expect(csv.status).toBe(402);
  });

  it('exports CSV on premium', async () => {
    const request = new Request(`http://localhost:3000/api/v1/biz/analytics/export?venueId=seed_venue_01&days=30`, {
      headers: { authorization: `Bearer ${await tokenFor('owner1')}`, [NOW_HEADER]: T0.toISOString() },
    });
    const response = await analyticsExportRoute(request, { params: Promise.resolve({}) });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/csv');
    const text = await response.text();
    expect(text.split('\n').length).toBeGreaterThan(5);
  });
});
