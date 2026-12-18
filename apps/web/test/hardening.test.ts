/**
 * Regression tests for the api + security review: production config fails closed, rate limits
 * keyed on a trusted client IP, abandoned online checkouts out of the stats, partial refunds,
 * local "today" for review visit dates, daily jobs scheduling, option group translations.
 */
import { prisma } from '@ordery/db';
import { SEED_MAIN_VENUE } from '@ordery/db/seed-constants';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { POST as createRoute } from '@/app/api/v1/orders/route';
import { POST as unavailableRoute } from '@/app/api/v1/biz/orders/[orderId]/items/[orderItemId]/unavailable/route';
import { GET as historyRoute } from '@/app/api/v1/biz/venues/[venueId]/orders/route';
import { POST as webhookRoute } from '@/app/api/v1/payments/konnect/webhook/route';
import { route } from '@/server/api';
import { adminDashboard } from '@/server/admin/stats';
import { venueAnalytics } from '@/server/analytics/report';
import { nextDailyRun } from '@/server/cron';
import { dashboardOverview } from '@/server/dashboard/overview';
import { assertProductionConfig, env, productionConfigProblems } from '@/server/env';
import { cancelAbandonedOnlineOrders } from '@/server/orders/jobs';
import type { OrderView } from '@/server/orders/dto';
import { settlePayment, signMockWebhook } from '@/server/payments';
import { getBusinessPlan } from '@/server/plan';
import { getVenueMenu } from '@/server/public/venue';
import { assertVisitDateNotFuture } from '@/server/public/reviews';
import {
  clientIp,
  setRateLimiter,
  withTrustedClientIp,
  MemoryRateLimiter,
} from '@/server/rate-limit';
import { call, ORIGIN, type ErrorBody } from './helpers';

const VENUE = SEED_MAIN_VENUE.id;
const T1 = SEED_MAIN_VENUE.tableT1.qrToken;
/** Wednesday 18 Nov 2026, 11:00 in Tunis — open. */
const MORNING = '2026-11-18T10:00:00.000Z';
const GUEST = { guestName: 'Amira', guestPhone: '+216 22 123 456' };
const CAPPUCCINO = {
  itemId: 'seed_item_01_cappuccino',
  variantId: 'seed_var_01_cappuccino_2',
  optionIds: ['seed_opt_01_cappuccino_1'],
  qty: 1,
};
const EXPRESS = { itemId: 'seed_item_01_express', qty: 1 };

const saved: Record<string, string | undefined> = {};
function setEnv(name: string, value: string | undefined): void {
  if (!(name in saved)) saved[name] = process.env[name];
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}
afterEach(() => {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
    delete saved[name];
  }
});

const previousRateLimit = process.env.RATE_LIMIT_DISABLED;
beforeAll(() => {
  process.env.RATE_LIMIT_DISABLED = '1';
});
afterAll(() => {
  process.env.RATE_LIMIT_DISABLED = previousRateLimit;
});

function place(paymentMethod: 'cash' | 'konnect', at = MORNING) {
  return call<OrderView & ErrorBody>(createRoute, '/api/v1/orders', {
    method: 'POST',
    headers: { 'x-ordery-now': at, origin: ORIGIN },
    body: {
      venueId: VENUE,
      type: 'dine_in',
      qrToken: T1,
      paymentMethod,
      items: [CAPPUCCINO, EXPRESS],
      ...GUEST,
    },
  });
}

describe('production configuration fails closed', () => {
  const prod = {
    NODE_ENV: 'production',
    NEXT_PUBLIC_APP_URL: 'https://ordery.app',
  } as NodeJS.ProcessEnv;

  it('refuses dev secrets and mock payments in production, but not in dev or the e2e build', () => {
    expect(productionConfigProblems({ ...prod })).toEqual(
      expect.arrayContaining([expect.stringContaining('BETTER_AUTH_SECRET')]),
    );
    expect(
      productionConfigProblems({
        ...prod,
        BETTER_AUTH_SECRET: 'dev-only-secret-change-me-0123456789abcdef',
      }),
    ).toHaveLength(1);
    const strong = { ...prod, BETTER_AUTH_SECRET: 'a'.repeat(48) };
    expect(productionConfigProblems(strong)).toEqual([]);
    expect(productionConfigProblems({ ...strong, PAYMENT_MOCK: 'true' })[0]).toContain(
      'PAYMENT_MOCK',
    );
    expect(
      productionConfigProblems({
        ...strong,
        KONNECT_WEBHOOK_SECRET: 'dev-konnect-webhook-secret',
      })[0],
    ).toContain('KONNECT_WEBHOOK_SECRET');
    expect(() => assertProductionConfig({ ...strong, CRON_SECRET: 'dev-cron-secret' })).toThrow(
      /CRON_SECRET/,
    );
    expect(productionConfigProblems({ NODE_ENV: 'development' } as NodeJS.ProcessEnv)).toEqual([]);
    expect(productionConfigProblems({ ...prod, E2E: '1', PAYMENT_MOCK: 'true' })).toEqual([]);
    // A local production build (smoke crawl) is not a deployment; a missing URL is no excuse.
    expect(
      productionConfigProblems({ ...prod, NEXT_PUBLIC_APP_URL: 'http://localhost:3401' }),
    ).toEqual([]);
    expect(productionConfigProblems({ NODE_ENV: 'production' } as NodeJS.ProcessEnv)).toHaveLength(
      1,
    );
  });

  it('never runs mock Konnect in production, so a self-signed mock webhook is refused', async () => {
    const order = (await place('konnect')).body;
    const payment = await prisma.payment.findUniqueOrThrow({ where: { id: order.paymentId! } });
    expect(payment.providerRef).toMatch(/^mock_/);
    const sig = signMockWebhook(payment.providerRef!, 'paid'); // the public dev secret

    setEnv('NODE_ENV', 'production');
    setEnv('E2E', undefined);
    setEnv('PAYMENT_MOCK', undefined);
    expect(env.paymentMock).toBe(false);
    const res = await call<ErrorBody>(
      webhookRoute,
      `/api/v1/payments/konnect/webhook?payment_ref=${payment.providerRef}&status=paid&sig=${sig}`,
      { method: 'POST' },
    );
    expect(res.status).toBe(403);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe(
      'pending',
    );
    setEnv('PAYMENT_MOCK', 'true');
    expect(env.paymentMock).toBe(false);
  });
});

describe('client IP for rate limits', () => {
  const h = (init: Record<string, string>) => new Headers(init);

  it('reads X-Forwarded-For from the right (trusted proxy hops), ignoring what the client prepended', () => {
    expect(clientIp(h({ 'x-forwarded-for': '1.2.3.4, 203.0.113.7' }), { hops: 1 })).toBe(
      '203.0.113.7',
    );
    expect(clientIp(h({ 'x-forwarded-for': '1.2.3.4, 203.0.113.7, 10.0.0.2' }), { hops: 2 })).toBe(
      '203.0.113.7',
    );
    expect(clientIp(h({ 'x-forwarded-for': '203.0.113.7' }), { hops: 2 })).toBe('203.0.113.7');
    expect(clientIp(h({ 'x-forwarded-for': '1.2.3.4' }), { hops: 0 })).toBe('unknown');
    expect(clientIp(h({ 'x-real-ip': '9.9.9.9' }), { hops: 1 })).toBe('unknown');
  });

  it('uses only CLIENT_IP_HEADER when configured', () => {
    const headers = h({ 'fly-client-ip': '198.51.100.4', 'x-forwarded-for': '1.2.3.4' });
    expect(clientIp(headers, { header: 'fly-client-ip' })).toBe('198.51.100.4');
    setEnv('CLIENT_IP_HEADER', 'Fly-Client-IP');
    expect(clientIp(headers)).toBe('198.51.100.4');
    expect(clientIp(h({ 'x-forwarded-for': '1.2.3.4' }))).toBe('unknown');
  });

  it('a forged X-Forwarded-For entry does not open a new rate-limit bucket', async () => {
    setEnv('RATE_LIMIT_DISABLED', '');
    setRateLimiter(new MemoryRateLimiter());
    try {
      const handler = route({
        auth: 'public',
        rateLimit: { name: 'xff-test', limit: 2, windowSec: 60, by: 'ip' },
        handler: () => ({ ok: true }),
      });
      const statuses: number[] = [];
      for (let i = 0; i < 4; i += 1) {
        const res = await call(handler, '/api/v1/x', {
          headers: { 'x-forwarded-for': `10.9.${i}.1, 203.0.113.50` },
        });
        statuses.push(res.status);
      }
      expect(statuses).toEqual([200, 200, 429, 429]);
    } finally {
      setRateLimiter(null);
    }
  });

  it('hands Better Auth the trusted IP only (a client-sent x-ordery-client-ip is replaced)', async () => {
    const request = new Request(`${ORIGIN}/api/v1/auth/sign-in/email`, {
      method: 'POST',
      headers: {
        'x-forwarded-for': '6.6.6.6, 203.0.113.9',
        'x-ordery-client-ip': '6.6.6.6',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ a: 1 }),
    });
    const forwarded = withTrustedClientIp(request);
    expect(forwarded.headers.get('x-ordery-client-ip')).toBe('203.0.113.9');
    expect(await forwarded.json()).toEqual({ a: 1 });
  });
});

describe('abandoned online checkouts', () => {
  it('are neither orders nor revenue (analytics, dashboard home, history) and get cancelled', async () => {
    const venue = await prisma.venue.findUniqueOrThrow({ where: { id: VENUE } });
    const plan = await getBusinessPlan(venue.businessId);
    const now = new Date('2026-11-18T12:00:00.000Z');
    const admin = { id: 'admin', role: 'admin' as const };
    const historyQuery = `/api/v1/biz/venues/${VENUE}/orders?from=2026-11-18&to=2026-11-18`;
    const history = async () =>
      (
        await call<{ summary: { count: number; revenueMillimes: number }; items: OrderView[] }>(
          historyRoute,
          historyQuery,
          {
            as: 'owner1',
            params: { venueId: VENUE },
          },
        )
      ).body;

    const before = await venueAnalytics(VENUE, 7, plan.limits, { now });
    const overviewBefore = await dashboardOverview(VENUE, admin, now);
    const historyBefore = await history();

    const abandoned = (await place('konnect')).body;
    expect(abandoned.paymentStatus).toBe('pending');

    const after = await venueAnalytics(VENUE, 7, plan.limits, { now });
    expect(after.kpis.orders).toBe(before.kpis.orders);
    expect(after.kpis.revenueMillimes).toBe(before.kpis.revenueMillimes);
    const overviewAfter = await dashboardOverview(VENUE, admin, now);
    expect(overviewAfter.today).toMatchObject({
      orders: overviewBefore.today.orders,
      pending: overviewBefore.today.pending,
      revenueMillimes: overviewBefore.today.revenueMillimes,
    });
    const historyAfter = await history();
    expect(historyAfter.summary).toEqual(historyBefore.summary);
    expect(historyAfter.items.some((o) => o.id === abandoned.id)).toBe(false);

    // A paid one counts.
    const paid = (await place('konnect')).body;
    await settlePayment(paid.paymentId!, 'paid');
    const withPaid = await venueAnalytics(VENUE, 7, plan.limits, { now });
    expect(withPaid.kpis.orders).toBe(before.kpis.orders + 1);
    expect(withPaid.kpis.revenueMillimes).toBe(before.kpis.revenueMillimes + paid.totalMillimes);

    // The daily job closes the abandoned checkout an hour later (not the paid one).
    expect(await cancelAbandonedOnlineOrders(new Date('2026-11-18T10:30:00.000Z'))).toBe(0);
    expect(
      await cancelAbandonedOnlineOrders(new Date(Date.now() + 2 * 3_600_000)),
    ).toBeGreaterThanOrEqual(1);
    expect(await prisma.order.findUniqueOrThrow({ where: { id: abandoned.id } })).toMatchObject({
      status: 'cancelled',
      paymentStatus: 'cancelled',
    });
    expect(await prisma.order.findUniqueOrThrow({ where: { id: paid.id } })).toMatchObject({
      paymentStatus: 'paid',
    });
  });
});

describe('dropping a line from a paid order', () => {
  it('records the amount owed back on the order and the payment; admin revenue is net of it', async () => {
    const order = (await place('konnect')).body;
    await settlePayment(order.paymentId!, 'paid');
    const statsBefore = await adminDashboard(new Date());
    const line = order.items.find((i) => i.itemId === EXPRESS.itemId)!;
    const res = await call<OrderView>(
      unavailableRoute,
      `/api/v1/biz/orders/${order.id}/items/${line.id}/unavailable`,
      {
        method: 'POST',
        as: 'waiter',
        params: { orderId: order.id, orderItemId: line.id },
        body: { soldOut: false },
      },
    );
    expect(res.status).toBe(200);
    const owed = order.totalMillimes - res.body.totalMillimes;
    expect(owed).toBe(2800);
    expect(res.body.refundDueMillimes).toBe(owed);
    const payment = await prisma.payment.findUniqueOrThrow({ where: { id: order.paymentId! } });
    expect(payment).toMatchObject({
      status: 'paid',
      amountMillimes: order.totalMillimes,
      refundedMillimes: owed,
    });
    const statsAfter = await adminDashboard(new Date());
    expect(statsAfter.revenueByPurpose.order).toBe(statsBefore.revenueByPurpose.order - owed);
    expect(statsAfter.refundedByPurpose.order).toBe(statsBefore.refundedByPurpose.order + owed);
    const log = await prisma.auditLog.findFirstOrThrow({
      where: { action: 'order.item_unavailable', entityId: order.id },
    });
    expect(JSON.stringify(log.diff)).toContain('refundDueMillimes');
  });
});

describe('review visit date', () => {
  it('compares with today in Africa/Tunis, not UTC', () => {
    // 00:30 in Tunis on 11 Dec = 23:30Z on 10 Dec.
    const now = new Date('2026-12-10T23:30:00.000Z');
    expect(() => assertVisitDateNotFuture('2026-12-11', now)).not.toThrow();
    expect(() => assertVisitDateNotFuture('2026-12-12', now)).toThrow(/future/);
    expect(() => assertVisitDateNotFuture(null, now)).not.toThrow();
  });
});

describe('daily jobs schedule', () => {
  it('runs at 00:05 Africa/Tunis, strictly after the given instant', () => {
    expect(nextDailyRun(new Date('2026-12-10T12:00:00.000Z')).toISOString()).toBe(
      '2026-12-10T23:05:00.000Z',
    );
    expect(nextDailyRun(new Date('2026-12-10T23:00:00.000Z')).toISOString()).toBe(
      '2026-12-10T23:05:00.000Z',
    );
    expect(nextDailyRun(new Date('2026-12-10T23:05:00.000Z')).toISOString()).toBe(
      '2026-12-11T23:05:00.000Z',
    );
  });
});

describe('option group names', () => {
  it('are served in Arabic and English with the public menu', async () => {
    const menu = await getVenueMenu(VENUE, {
      now: new Date(MORNING),
      locale: 'ar',
      menuUpdatedAt: null,
    });
    const options = menu.menus.flatMap((m) =>
      m.sections.flatMap((s) => s.items.flatMap((i) => i.options)),
    );
    const milk = options.find((o) => o.group === 'Lait');
    expect(milk).toMatchObject({ groupAr: 'الحليب', groupEn: 'Milk' });
  });
});
