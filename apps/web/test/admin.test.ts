/**
 * Admin back-office: admin-only access on every admin route, venue verify / suspend / edit,
 * moderation (hide / restore + rating recompute, ban prevents sign-in and posting), banner
 * approval flow through the admin routes (approve → pay → cancel + refund), boost refund through
 * the payment provider, plans & pricing config validation, content lists, users export / delete,
 * audit log filters and the public catalog.
 */
import { prisma } from '@ordery/db';
import { SEED_PASSWORDS } from '@ordery/db/seed-constants';
import { afterAll, describe, expect, it } from 'vitest';
import '@/server/payments/hooks';
import { GET as auditRoute } from '@/app/api/v1/admin/audit/route';
import { POST as bannerCancelRoute } from '@/app/api/v1/admin/banners/[bannerId]/cancel/route';
import { POST as bannerReviewRoute } from '@/app/api/v1/admin/banners/[bannerId]/review/route';
import { GET as bannersRoute } from '@/app/api/v1/admin/banners/route';
import { POST as boostActionRoute } from '@/app/api/v1/admin/boosts/[boostId]/route';
import { GET as boostsRoute } from '@/app/api/v1/admin/boosts/route';
import { PUT as bannerPricingRoute } from '@/app/api/v1/admin/config/banner-pricing/route';
import { PUT as pricingRoute } from '@/app/api/v1/admin/config/pricing/route';
import { GET as configRoute } from '@/app/api/v1/admin/config/route';
import { PATCH as contentItemRoute } from '@/app/api/v1/admin/content/items/[kind]/[code]/route';
import { DELETE as neighborhoodDeleteRoute, PATCH as neighborhoodPatchRoute } from '@/app/api/v1/admin/content/neighborhoods/[id]/route';
import { POST as neighborhoodsRoute } from '@/app/api/v1/admin/content/neighborhoods/route';
import { DELETE as ramadanDeleteRoute } from '@/app/api/v1/admin/content/ramadan/[year]/route';
import { PUT as ramadanRoute } from '@/app/api/v1/admin/content/ramadan/route';
import { GET as contentRoute } from '@/app/api/v1/admin/content/route';
import { PATCH as planRoute } from '@/app/api/v1/admin/plans/[code]/route';
import { POST as moderateRoute } from '@/app/api/v1/admin/reviews/[reviewId]/route';
import { GET as reviewsRoute } from '@/app/api/v1/admin/reviews/route';
import { GET as statsRoute } from '@/app/api/v1/admin/stats/route';
import { GET as userExportRoute } from '@/app/api/v1/admin/users/[userId]/export/route';
import { DELETE as userDeleteRoute, GET as userRoute, PATCH as userPatchRoute } from '@/app/api/v1/admin/users/[userId]/route';
import { GET as usersRoute } from '@/app/api/v1/admin/users/route';
import { GET as venueRoute, PATCH as venuePatchRoute } from '@/app/api/v1/admin/venues/[venueId]/route';
import { GET as venuesRoute } from '@/app/api/v1/admin/venues/route';
import { GET as catalogRoute } from '@/app/api/v1/catalog/route';
import { GET as suggestRoute } from '@/app/api/v1/search/suggest/route';
import { GET as publicVenuesRoute } from '@/app/api/v1/venues/route';
import { GET as meRoute } from '@/app/api/v1/me/route';
import { auth } from '@/server/auth/auth';
import { DEFAULT_CATALOG, catalogOptions } from '@/lib/catalog';
import { getCatalog } from '@/server/admin/content';
import { recomputeVenueRating } from '@/server/public/reviews';
import { settlePayment } from '@/server/payments';
import type { RouteHandler } from '@/server/route';
import { call, type ErrorBody } from './helpers';

const MAIN_VENUE = 'seed_venue_01';
const T0 = new Date('2026-11-20T09:00:00.000Z');
const at = (d: Date) => ({ 'x-ordery-now': d.toISOString() });
const DAY = 86_400_000;

const created = { banners: [] as string[], neighborhoods: [] as string[] };
/** Seed rows this file changes, put back afterwards (the test database is shared by every test file). */
const restore: (() => Promise<unknown>)[] = [];

afterAll(async () => {
  for (const undo of restore.reverse()) await undo();
  await prisma.payment.deleteMany({ where: { purpose: 'banner', refId: { in: created.banners } } });
  await prisma.banner.deleteMany({ where: { id: { in: created.banners } } });
  await prisma.neighborhood.deleteMany({ where: { id: { in: created.neighborhoods } } });
});

async function userId(email: string): Promise<string> {
  return (await prisma.user.findUniqueOrThrow({ where: { email }, select: { id: true } })).id;
}

describe('admin-only access', () => {
  const routes: { name: string; handler: RouteHandler; method: string; path: string; params?: Record<string, string>; body?: unknown }[] = [
    { name: 'stats', handler: statsRoute, method: 'GET', path: '/api/v1/admin/stats' },
    { name: 'venues', handler: venuesRoute, method: 'GET', path: '/api/v1/admin/venues' },
    { name: 'venue', handler: venueRoute, method: 'GET', path: `/api/v1/admin/venues/${MAIN_VENUE}`, params: { venueId: MAIN_VENUE } },
    { name: 'venue patch', handler: venuePatchRoute, method: 'PATCH', path: `/api/v1/admin/venues/${MAIN_VENUE}`, params: { venueId: MAIN_VENUE }, body: { verified: true } },
    { name: 'reviews', handler: reviewsRoute, method: 'GET', path: '/api/v1/admin/reviews' },
    { name: 'moderate', handler: moderateRoute, method: 'POST', path: '/api/v1/admin/reviews/x', params: { reviewId: 'x' }, body: { action: 'hide' } },
    { name: 'users', handler: usersRoute, method: 'GET', path: '/api/v1/admin/users' },
    { name: 'user', handler: userRoute, method: 'GET', path: '/api/v1/admin/users/x', params: { userId: 'x' } },
    { name: 'user patch', handler: userPatchRoute, method: 'PATCH', path: '/api/v1/admin/users/x', params: { userId: 'x' }, body: { banned: true } },
    { name: 'user delete', handler: userDeleteRoute, method: 'DELETE', path: '/api/v1/admin/users/x', params: { userId: 'x' } },
    { name: 'user export', handler: userExportRoute, method: 'GET', path: '/api/v1/admin/users/x/export', params: { userId: 'x' } },
    { name: 'boosts', handler: boostsRoute, method: 'GET', path: '/api/v1/admin/boosts' },
    { name: 'boost action', handler: boostActionRoute, method: 'POST', path: '/api/v1/admin/boosts/x', params: { boostId: 'x' }, body: { action: 'cancel' } },
    { name: 'banners', handler: bannersRoute, method: 'GET', path: '/api/v1/admin/banners' },
    { name: 'banner review', handler: bannerReviewRoute, method: 'POST', path: '/api/v1/admin/banners/x/review', params: { bannerId: 'x' }, body: { decision: 'approve' } },
    { name: 'banner cancel', handler: bannerCancelRoute, method: 'POST', path: '/api/v1/admin/banners/x/cancel', params: { bannerId: 'x' }, body: {} },
    { name: 'config', handler: configRoute, method: 'GET', path: '/api/v1/admin/config' },
    { name: 'pricing', handler: pricingRoute, method: 'PUT', path: '/api/v1/admin/config/pricing', body: {} },
    { name: 'banner pricing', handler: bannerPricingRoute, method: 'PUT', path: '/api/v1/admin/config/banner-pricing', body: {} },
    { name: 'plan', handler: planRoute, method: 'PATCH', path: '/api/v1/admin/plans/pro', params: { code: 'pro' }, body: {} },
    { name: 'content', handler: contentRoute, method: 'GET', path: '/api/v1/admin/content' },
    { name: 'content item', handler: contentItemRoute, method: 'PATCH', path: '/api/v1/admin/content/items/amenity/wifi', params: { kind: 'amenity', code: 'wifi' }, body: { active: false } },
    { name: 'neighborhoods', handler: neighborhoodsRoute, method: 'POST', path: '/api/v1/admin/content/neighborhoods', body: {} },
    { name: 'neighborhood patch', handler: neighborhoodPatchRoute, method: 'PATCH', path: '/api/v1/admin/content/neighborhoods/x', params: { id: 'x' }, body: {} },
    { name: 'neighborhood delete', handler: neighborhoodDeleteRoute, method: 'DELETE', path: '/api/v1/admin/content/neighborhoods/x', params: { id: 'x' } },
    { name: 'ramadan', handler: ramadanRoute, method: 'PUT', path: '/api/v1/admin/content/ramadan', body: {} },
    { name: 'ramadan delete', handler: ramadanDeleteRoute, method: 'DELETE', path: '/api/v1/admin/content/ramadan/2030', params: { year: '2030' } },
    { name: 'audit', handler: auditRoute, method: 'GET', path: '/api/v1/admin/audit' },
  ];

  it.each(routes)('$name: 401 for guests, 403 for owners, staff and customers', async (r) => {
    const guest = await call<ErrorBody>(r.handler, r.path, { method: r.method, params: r.params, body: r.body });
    expect(guest.status).toBe(401);
    for (const as of ['owner1', 'manager', 'customer'] as const) {
      const res = await call<ErrorBody>(r.handler, r.path, { method: r.method, params: r.params, body: r.body, as });
      expect(res.status, `${r.name} as ${as}`).toBe(403);
    }
  });

  it('the admin gets the dashboard numbers', async () => {
    const res = await call<{
      venues: { total: number };
      revenueByPurpose: Record<string, number>;
      monthly: { month: string }[];
      queues: { reportedReviews: number };
      physicalOrdersByStatus: Record<string, number>;
    }>(statsRoute, '/api/v1/admin/stats', { as: 'admin', headers: at(T0) });
    expect(res.status).toBe(200);
    expect(res.body.venues.total).toBeGreaterThanOrEqual(30);
    expect(res.body.revenueByPurpose.boost).toBeGreaterThan(0);
    expect(Number.isInteger(res.body.revenueByPurpose.order)).toBe(true);
    expect(res.body.monthly).toHaveLength(6);
    expect(res.body.queues.reportedReviews).toBeGreaterThanOrEqual(1);
    expect(res.body.physicalOrdersByStatus.delivered).toBeGreaterThanOrEqual(1);
  });
});

describe('venues', () => {
  it('lists and searches venues', async () => {
    const res = await call<{ items: { id: string; name: string }[]; total: number }>(venuesRoute, '/api/v1/admin/venues?q=jasmin%20du%20lac', { as: 'admin' });
    expect(res.status).toBe(200);
    expect(res.body.items.map((v) => v.id)).toContain(MAIN_VENUE);
  });

  it('suspending needs a reason, hides the venue and is audited; reinstating restores it', async () => {
    const venueId = 'seed_venue_03';
    const noReason = await call<ErrorBody>(venuePatchRoute, `/api/v1/admin/venues/${venueId}`, {
      method: 'PATCH',
      as: 'admin',
      params: { venueId },
      body: { status: 'suspended' },
    });
    expect(noReason.status).toBe(422);

    const res = await call<{ status: string }>(venuePatchRoute, `/api/v1/admin/venues/${venueId}`, {
      method: 'PATCH',
      as: 'admin',
      params: { venueId },
      body: { status: 'suspended', reason: 'Fake photos reported by customers' },
    });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('suspended');
    const log = await prisma.auditLog.findFirst({ where: { action: 'venue.suspend', entityId: venueId } });
    expect(log).not.toBeNull();
    const owner = await prisma.venue.findUniqueOrThrow({ where: { id: venueId }, select: { business: { select: { ownerId: true } } } });
    const notice = await prisma.notification.findFirst({ where: { userId: owner.business.ownerId, type: 'system' }, orderBy: { createdAt: 'desc' } });
    expect(JSON.stringify(notice?.payload)).toContain('admin.notify.suspended');

    const back = await call<{ status: string }>(venuePatchRoute, `/api/v1/admin/venues/${venueId}`, {
      method: 'PATCH',
      as: 'admin',
      params: { venueId },
      body: { status: 'published' },
    });
    expect(back.body.status).toBe('published');
    expect(await prisma.auditLog.count({ where: { action: 'venue.unsuspend', entityId: venueId } })).toBe(1);
  });

  it('edits core fields (search text follows) and verifies', async () => {
    const venueId = 'seed_venue_04';
    const before = await prisma.venue.findUniqueOrThrow({ where: { id: venueId } });
    const res = await call<{ name: string; verified: boolean }>(venuePatchRoute, `/api/v1/admin/venues/${venueId}`, {
      method: 'PATCH',
      as: 'admin',
      params: { venueId },
      body: { name: 'Café Testé Admin', verified: !before.verified },
    });
    expect(res.status).toBe(200);
    const after = await prisma.venue.findUniqueOrThrow({ where: { id: venueId } });
    expect(after.name).toBe('Café Testé Admin');
    expect(after.searchText).toContain('cafe teste admin');
    expect(after.verified).toBe(!before.verified);
    expect(after.slug).toBe(before.slug);
    await prisma.venue.update({ where: { id: venueId }, data: { name: before.name, searchText: before.searchText, verified: before.verified } });

    const bad = await call<ErrorBody>(venuePatchRoute, `/api/v1/admin/venues/${venueId}`, {
      method: 'PATCH',
      as: 'admin',
      params: { venueId },
      body: { phone: '12345' },
    });
    expect(bad.status).toBe(422);
  });

  it('read-only owner view returns the venue as its owner sees it', async () => {
    const res = await call<{ venue: { id: string }; menus: unknown[]; counts: { items: number }; billing: { plan: { code: string } } | null }>(
      venueRoute,
      `/api/v1/admin/venues/${MAIN_VENUE}`,
      { as: 'admin', params: { venueId: MAIN_VENUE }, headers: at(T0) },
    );
    expect(res.status).toBe(200);
    expect(res.body.venue.id).toBe(MAIN_VENUE);
    expect(res.body.counts.items).toBeGreaterThan(10);
    expect(res.body.billing?.plan.code).toBe('premium');
  });
});

describe('moderation', () => {
  it('lists reported reviews, hides one (rating recomputed, reports resolved) and restores it', async () => {
    const queue = await call<{ items: { id: string; openReports: number; venue: { id: string } }[]; counts: { reported: number } }>(
      reviewsRoute,
      '/api/v1/admin/reviews?filter=reported',
      { as: 'admin' },
    );
    expect(queue.status).toBe(200);
    expect(queue.body.items.length).toBeGreaterThan(0);
    const target = queue.body.items[0]!;
    expect(target.openReports).toBeGreaterThan(0);
    const review = await prisma.review.findUniqueOrThrow({ where: { id: target.id } });
    const reportsBefore = await prisma.reviewReport.findMany({ where: { reviewId: target.id }, select: { id: true, resolvedAt: true } });
    restore.push(async () => {
      await prisma.review.update({ where: { id: review.id }, data: { status: review.status, moderationNote: review.moderationNote } });
      for (const r of reportsBefore) await prisma.reviewReport.update({ where: { id: r.id }, data: { resolvedAt: r.resolvedAt } });
      await recomputeVenueRating(review.venueId);
    });

    const hide = await call<{ status: string; resolvedReports: number }>(moderateRoute, `/api/v1/admin/reviews/${target.id}`, {
      method: 'POST',
      as: 'admin',
      params: { reviewId: target.id },
      body: { action: 'hide', reason: 'Insults' },
    });
    expect(hide.status).toBe(200);
    expect(hide.body.status).toBe('hidden');
    expect(hide.body.resolvedReports).toBeGreaterThan(0);
    const visible = await prisma.review.count({ where: { venueId: review.venueId, status: 'visible' } });
    expect((await prisma.venue.findUniqueOrThrow({ where: { id: review.venueId } })).reviewCount).toBe(visible);

    const restored = await call<{ status: string }>(moderateRoute, `/api/v1/admin/reviews/${target.id}`, {
      method: 'POST',
      as: 'admin',
      params: { reviewId: target.id },
      body: { action: 'restore' },
    });
    expect(restored.body.status).toBe('visible');
    expect(await prisma.auditLog.count({ where: { entity: 'review', entityId: target.id, action: { in: ['review.hide', 'review.restore'] } } })).toBe(2);
  });

  it('a banned user cannot sign in nor use an existing token; unbanning restores access', async () => {
    const email = 'customer2@ordery.local';
    const id = await userId(email);
    const reviewsBefore = await prisma.review.findMany({ where: { userId: id }, select: { id: true, status: true, moderationNote: true, venueId: true } });
    restore.push(async () => {
      for (const r of reviewsBefore) await prisma.review.update({ where: { id: r.id }, data: { status: r.status, moderationNote: r.moderationNote } });
      for (const venueId of new Set(reviewsBefore.map((r) => r.venueId))) await recomputeVenueRating(venueId);
    });
    const signIn = await auth.api.signInEmail({ body: { email, password: SEED_PASSWORDS.customer } });
    const token = signIn.token;
    expect(token).toBeTruthy();
    const me = await call(meRoute, '/api/v1/me', { headers: { authorization: `Bearer ${token}` } });
    expect(me.status).toBe(200);

    const ban = await call(userPatchRoute, `/api/v1/admin/users/${id}`, {
      method: 'PATCH',
      as: 'admin',
      params: { userId: id },
      body: { banned: true, banReason: 'Spam reviews', hideReviews: true },
    });
    expect(ban.status).toBe(200);
    expect(await prisma.session.count({ where: { userId: id } })).toBe(0);
    expect(await prisma.review.count({ where: { userId: id, status: 'visible' } })).toBe(0);

    await expect(auth.api.signInEmail({ body: { email, password: SEED_PASSWORDS.customer } })).rejects.toThrow();
    const after = await call(meRoute, '/api/v1/me', { headers: { authorization: `Bearer ${token}` } });
    expect(after.status).toBeGreaterThanOrEqual(401);

    const unban = await call(userPatchRoute, `/api/v1/admin/users/${id}`, {
      method: 'PATCH',
      as: 'admin',
      params: { userId: id },
      body: { banned: false },
    });
    expect(unban.status).toBe(200);
    const again = await auth.api.signInEmail({ body: { email, password: SEED_PASSWORDS.customer } });
    expect(again.token).toBeTruthy();
    expect(await prisma.auditLog.count({ where: { entity: 'user', entityId: id, action: { in: ['user.ban', 'user.unban'] } } })).toBe(2);
  });

  it('refuses to ban an admin or yourself', async () => {
    const adminId = await userId('admin@ordery.local');
    const res = await call<ErrorBody>(userPatchRoute, `/api/v1/admin/users/${adminId}`, {
      method: 'PATCH',
      as: 'admin',
      params: { userId: adminId },
      body: { banned: true, banReason: 'oops' },
    });
    expect(res.status).toBe(409);
    expect(res.body.error.details?.reason).toBe('self');
  });
});

describe('banners and boosts', () => {
  async function pendingBanner(): Promise<string> {
    const venue = await prisma.venue.findUniqueOrThrow({ where: { id: MAIN_VENUE } });
    const banner = await prisma.banner.create({
      data: {
        venueId: venue.id,
        businessId: venue.businessId,
        image: { thumb: '/t.webp', card: '/c.webp', full: '/f.webp' },
        targetVenueId: venue.id,
        placement: 'search_inline',
        scopeKind: 'governorate',
        governorate: venue.governorate,
        scopeKey: `gov:${venue.governorate}`,
        startsAt: new Date(T0.getTime() + DAY),
        endsAt: new Date(T0.getTime() + 8 * DAY),
        priceMillimes: 56_000,
        status: 'pending_review',
      },
    });
    created.banners.push(banner.id);
    return banner.id;
  }

  it('approve → owner pays → active → admin cancels with refund', async () => {
    const id = await pendingBanner();
    const queue = await call<{ items: { id: string }[]; counts: Record<string, number> }>(bannersRoute, '/api/v1/admin/banners', { as: 'admin', headers: at(T0) });
    expect(queue.body.items.map((b) => b.id)).toContain(id);

    const approved = await call<{ status: string; paymentId: string | null; priceMillimes: number }>(bannerReviewRoute, `/api/v1/admin/banners/${id}/review`, {
      method: 'POST',
      as: 'admin',
      params: { bannerId: id },
      headers: at(T0),
      body: { decision: 'approve', priceMillimes: 40_000 },
    });
    expect(approved.status).toBe(200);
    expect(approved.body.status).toBe('approved');
    expect(approved.body.priceMillimes).toBe(40_000);
    expect(approved.body.paymentId).toBeTruthy();
    await settlePayment(approved.body.paymentId!, 'paid', { test: true });
    expect((await prisma.banner.findUniqueOrThrow({ where: { id } })).status).toBe('active');

    const cancel = await call<{ banner: { status: string }; refunds: { mode: string; amountMillimes: number }[] }>(
      bannerCancelRoute,
      `/api/v1/admin/banners/${id}/cancel`,
      { method: 'POST', as: 'admin', params: { bannerId: id }, headers: at(T0), body: { refund: true, reason: 'Owner request' } },
    );
    expect(cancel.status).toBe(200);
    expect(cancel.body.banner.status).toBe('cancelled');
    expect(cancel.body.refunds).toEqual([{ paymentId: approved.body.paymentId, amountMillimes: 40_000, mode: 'refunded' }]);
    const payment = await prisma.payment.findUniqueOrThrow({ where: { id: approved.body.paymentId! } });
    expect(payment.status).toBe('refunded');
    expect((payment.meta as { refund?: { mode: string } }).refund?.mode).toBe('refunded');
  });

  it('reject needs a reason; a free approval goes live at once', async () => {
    const a = await pendingBanner();
    const noReason = await call<ErrorBody>(bannerReviewRoute, `/api/v1/admin/banners/${a}/review`, {
      method: 'POST',
      as: 'admin',
      params: { bannerId: a },
      body: { decision: 'reject' },
    });
    expect(noReason.status).toBe(422);
    const rejected = await call<{ status: string; rejectionReason: string }>(bannerReviewRoute, `/api/v1/admin/banners/${a}/review`, {
      method: 'POST',
      as: 'admin',
      params: { bannerId: a },
      headers: at(T0),
      body: { decision: 'reject', reason: 'Image too blurry' },
    });
    expect(rejected.body.status).toBe('rejected');
    expect(rejected.body.rejectionReason).toBe('Image too blurry');

    const b = await pendingBanner();
    const free = await call<{ status: string }>(bannerReviewRoute, `/api/v1/admin/banners/${b}/review`, {
      method: 'POST',
      as: 'admin',
      params: { bannerId: b },
      headers: at(T0),
      body: { decision: 'approve', priceMillimes: 0 },
    });
    expect(free.body.status).toBe('active');
  });

  it('lists caps per area and refunds a live boost through the provider', async () => {
    const list = await call<{ items: { id: string; displayStatus: string }[]; caps: { type: string; live: number; cap: number }[] }>(
      boostsRoute,
      '/api/v1/admin/boosts?status=live',
      { as: 'admin', headers: at(T0) },
    );
    expect(list.status).toBe(200);
    expect(list.body.items.length).toBeGreaterThan(0);
    expect(list.body.items.every((b) => b.displayStatus === 'live')).toBe(true);
    expect(list.body.caps.some((c) => c.type === 'featured_home' && c.live >= 1 && c.cap >= 1)).toBe(true);

    const boostId = 'seed_boost_2';
    const boostBefore = await prisma.boost.findUniqueOrThrow({ where: { id: boostId } });
    const paymentsBefore = await prisma.payment.findMany({ where: { purpose: 'boost', refId: boostId } });
    restore.push(async () => {
      await prisma.boost.update({ where: { id: boostId }, data: { status: boostBefore.status, endsAt: boostBefore.endsAt } });
      for (const p of paymentsBefore) await prisma.payment.update({ where: { id: p.id }, data: { status: p.status, meta: p.meta ?? {} } });
    });
    const res = await call<{ status: string; refunds: { mode: string; amountMillimes: number }[] }>(boostActionRoute, `/api/v1/admin/boosts/${boostId}`, {
      method: 'POST',
      as: 'admin',
      params: { boostId },
      headers: at(T0),
      body: { action: 'refund', reason: 'Duplicate booking' },
    });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('cancelled');
    expect(res.body.refunds).toHaveLength(1);
    expect(res.body.refunds[0]!.mode).toBe('refunded');
    const payments = await prisma.payment.findMany({ where: { purpose: 'boost', refId: boostId } });
    expect(payments.every((p) => p.status === 'refunded')).toBe(true);
    expect(await prisma.auditLog.count({ where: { action: 'payment.refund', entity: 'payment', entityId: payments[0]!.id } })).toBe(1);

    const again = await call<ErrorBody>(boostActionRoute, `/api/v1/admin/boosts/${boostId}`, {
      method: 'POST',
      as: 'admin',
      params: { boostId },
      headers: at(T0),
      body: { action: 'cancel' },
    });
    expect(again.status).toBe(409);
  });
});

describe('plans & pricing config', () => {
  it('validates and saves the pricing config', async () => {
    const config = await call<{ pricing: { boost: { caps: Record<string, number> }; physicalMenu: { materialMultiplierPercent: Record<string, number> } } }>(
      configRoute,
      '/api/v1/admin/config',
      { as: 'admin' },
    );
    expect(config.status).toBe(200);
    const pricing = config.body.pricing;

    const zeroCap = await call<ErrorBody>(pricingRoute, '/api/v1/admin/config/pricing', {
      method: 'PUT',
      as: 'admin',
      body: { ...pricing, boost: { ...pricing.boost, caps: { ...pricing.boost.caps, featured_home: 0 } } },
    });
    expect(zeroCap.status).toBe(422);

    const unknownMaterial = await call<ErrorBody>(pricingRoute, '/api/v1/admin/config/pricing', {
      method: 'PUT',
      as: 'admin',
      body: {
        ...pricing,
        physicalMenu: { ...pricing.physicalMenu, materialMultiplierPercent: { ...pricing.physicalMenu.materialMultiplierPercent, gold: 900 } },
      },
    });
    expect(unknownMaterial.status).toBe(422);

    const floatPrice = await call<ErrorBody>(pricingRoute, '/api/v1/admin/config/pricing', {
      method: 'PUT',
      as: 'admin',
      body: { ...pricing, physicalMenu: { ...pricing.physicalMenu, tileUnitMillimes: 150.5 } },
    });
    expect(floatPrice.status).toBe(422);

    const ok = await call<{ boost: { caps: Record<string, number> } }>(pricingRoute, '/api/v1/admin/config/pricing', {
      method: 'PUT',
      as: 'admin',
      body: { ...pricing, boost: { ...pricing.boost, caps: { ...pricing.boost.caps, map_pin: 7 } } },
    });
    expect(ok.status).toBe(200);
    expect(ok.body.boost.caps.map_pin).toBe(7);
    expect(await prisma.auditLog.count({ where: { action: 'config.pricing_update' } })).toBeGreaterThanOrEqual(1);
    await call(pricingRoute, '/api/v1/admin/config/pricing', { method: 'PUT', as: 'admin', body: pricing });
  });

  it('validates plan updates', async () => {
    const freePrice = await call<ErrorBody>(planRoute, '/api/v1/admin/plans/free', {
      method: 'PATCH',
      as: 'admin',
      params: { code: 'free' },
      body: { priceMillimesMonthly: 5_000 },
    });
    expect(freePrice.status).toBe(422);
    const freeOff = await call<ErrorBody>(planRoute, '/api/v1/admin/plans/free', {
      method: 'PATCH',
      as: 'admin',
      params: { code: 'free' },
      body: { active: false },
    });
    expect(freeOff.status).toBe(409);

    const before = await prisma.plan.findUniqueOrThrow({ where: { code: 'pro' } });
    const badLimits = await call<ErrorBody>(planRoute, '/api/v1/admin/plans/pro', {
      method: 'PATCH',
      as: 'admin',
      params: { code: 'pro' },
      body: { limits: { venues: -1 } },
    });
    expect(badLimits.status).toBe(422);

    const config = await call<{ plans: { code: string; limits: { physicalMenuDiscountPercent: number } }[] }>(configRoute, '/api/v1/admin/config', { as: 'admin' });
    const pro = config.body.plans.find((p) => p.code === 'pro')!;
    const ok = await call<{ priceMillimesMonthly: number; limits: { physicalMenuDiscountPercent: number } }>(planRoute, '/api/v1/admin/plans/pro', {
      method: 'PATCH',
      as: 'admin',
      params: { code: 'pro' },
      body: { priceMillimesMonthly: 42_000, limits: { ...pro.limits, physicalMenuDiscountPercent: 5 } },
    });
    expect(ok.status).toBe(200);
    expect(ok.body.priceMillimesMonthly).toBe(42_000);
    expect(ok.body.limits.physicalMenuDiscountPercent).toBe(5);
    await prisma.plan.update({ where: { code: 'pro' }, data: { priceMillimesMonthly: before.priceMillimesMonthly, limits: before.limits ?? {} } });
  });

  it('validates banner pricing', async () => {
    const bad = await call<ErrorBody>(bannerPricingRoute, '/api/v1/admin/config/banner-pricing', {
      method: 'PUT',
      as: 'admin',
      body: { perDayMillimes: { home_top: -1, search_inline: 8_000 }, governorateMultiplierPercent: 250 },
    });
    expect(bad.status).toBe(422);
    const ok = await call(bannerPricingRoute, '/api/v1/admin/config/banner-pricing', {
      method: 'PUT',
      as: 'admin',
      body: { perDayMillimes: { home_top: 15_000, search_inline: 8_000 }, governorateMultiplierPercent: 250 },
    });
    expect(ok.status).toBe(200);
  });
});

describe('content lists', () => {
  it('neighborhoods: create, duplicate 409, deactivate (hidden from the public catalog), delete', async () => {
    const body = { governorate: 'tunis', city: 'La Marsa', name: 'Marsa Cube Test', nameAr: 'المرسى كوب', lat: 36.885, lng: 10.33 };
    const res = await call<{ id: string; slug: string; active: boolean }>(neighborhoodsRoute, '/api/v1/admin/content/neighborhoods', {
      method: 'POST',
      as: 'admin',
      body,
    });
    expect(res.status).toBe(201);
    created.neighborhoods.push(res.body.id);
    expect(res.body.slug).toBe('marsa-cube-test');
    const dup = await call<ErrorBody>(neighborhoodsRoute, '/api/v1/admin/content/neighborhoods', { method: 'POST', as: 'admin', body });
    expect(dup.status).toBe(409);

    // The search uses the same list: suggested while typing, and its slug filters the venues.
    const suggested = async () =>
      (await call<{ neighborhoods: { name: string; slug: string }[] }>(suggestRoute, '/api/v1/search/suggest?q=cube%20test')).body.neighborhoods;
    expect(await suggested()).toEqual([{ name: 'Marsa Cube Test', governorate: 'tunis', slug: 'marsa-cube-test' }]);
    const venue = await prisma.venue.findFirstOrThrow({ where: { status: 'published', governorate: 'tunis' } });
    await prisma.venue.update({ where: { id: venue.id }, data: { neighborhood: 'Marsa Cube Test' } });
    try {
      const found = await call<{ items: { id: string }[] }>(publicVenuesRoute, '/api/v1/venues?neighborhood=marsa-cube-test');
      expect(found.body.items.map((v) => v.id)).toEqual([venue.id]);
    } finally {
      await prisma.venue.update({ where: { id: venue.id }, data: { neighborhood: venue.neighborhood } });
    }

    let catalog = await call<{ neighborhoods: { name: string }[] }>(catalogRoute, '/api/v1/catalog');
    expect(catalog.body.neighborhoods.some((n) => n.name === 'Marsa Cube Test')).toBe(true);

    await call(neighborhoodPatchRoute, `/api/v1/admin/content/neighborhoods/${res.body.id}`, {
      method: 'PATCH',
      as: 'admin',
      params: { id: res.body.id },
      body: { active: false },
    });
    catalog = await call(catalogRoute, '/api/v1/catalog');
    expect(catalog.body.neighborhoods.some((n) => n.name === 'Marsa Cube Test')).toBe(false);
    expect(await suggested()).toEqual([]);

    const del = await call<{ deleted: boolean }>(neighborhoodDeleteRoute, `/api/v1/admin/content/neighborhoods/${res.body.id}`, {
      method: 'DELETE',
      as: 'admin',
      params: { id: res.body.id },
    });
    expect(del.body.deleted).toBe(true);
  });

  it('pickers show the admin labels, hide inactive entries but keep the ones already selected', () => {
    const active = DEFAULT_CATALOG.amenities
      .filter((a) => a.code !== 'parking')
      .map((a) => (a.code === 'wifi' ? { ...a, label: { fr: 'Wi-Fi gratuit', ar: 'واي فاي مجاني', en: 'Free Wi-Fi' } } : a));
    const options = (selected: string[]) => catalogOptions(active, DEFAULT_CATALOG.amenities, selected, 'fr');
    expect(options([]).find((o) => o.value === 'wifi')?.label).toBe('Wi-Fi gratuit');
    expect(options([]).some((o) => o.value === 'parking')).toBe(false);
    expect(options(['parking']).some((o) => o.value === 'parking')).toBe(true);
  });

  it('amenity labels / visibility are editable; unknown codes are refused', async () => {
    const wifiBefore = await prisma.contentItem.findUnique({ where: { kind_code: { kind: 'amenity', code: 'wifi' } } });
    restore.push(async () => {
      if (wifiBefore) await prisma.contentItem.update({ where: { id: wifiBefore.id }, data: { label: wifiBefore.label ?? {} } });
      else await prisma.contentItem.deleteMany({ where: { kind: 'amenity', code: 'wifi' } });
    });
    const res = await call<{ active: boolean; label: { fr: string } }>(contentItemRoute, '/api/v1/admin/content/items/amenity/wifi', {
      method: 'PATCH',
      as: 'admin',
      params: { kind: 'amenity', code: 'wifi' },
      body: { label: { fr: 'Wi-Fi gratuit', ar: 'واي فاي مجاني', en: 'Free Wi-Fi' } },
    });
    expect(res.status).toBe(200);
    expect(res.body.label.fr).toBe('Wi-Fi gratuit');
    const catalog = await getCatalog({ activeOnly: true });
    expect(catalog.amenities.find((a) => a.code === 'wifi')?.label.fr).toBe('Wi-Fi gratuit');

    const unknown = await call<ErrorBody>(contentItemRoute, '/api/v1/admin/content/items/amenity/jacuzzi', {
      method: 'PATCH',
      as: 'admin',
      params: { kind: 'amenity', code: 'jacuzzi' },
      body: { active: false },
    });
    expect(unknown.status).toBe(404);
  });

  it('Ramadan dates: 29–30 days in the year, upsert and delete', async () => {
    const tooLong = await call<ErrorBody>(ramadanRoute, '/api/v1/admin/content/ramadan', {
      method: 'PUT',
      as: 'admin',
      body: { year: 2031, start: '2031-01-15', end: '2031-03-15', approximate: true },
    });
    expect(tooLong.status).toBe(422);
    const ok = await call<{ year: number; start: string; end: string; approximate: boolean }>(ramadanRoute, '/api/v1/admin/content/ramadan', {
      method: 'PUT',
      as: 'admin',
      body: { year: 2031, start: '2031-01-15', end: '2031-02-13', approximate: false },
    });
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ year: 2031, start: '2031-01-15', end: '2031-02-13', approximate: false });
    const content = await call<{ ramadan: { year: number }[] }>(contentRoute, '/api/v1/admin/content', { as: 'admin' });
    expect(content.body.ramadan.some((r) => r.year === 2031)).toBe(true);
    const del = await call(ramadanDeleteRoute, '/api/v1/admin/content/ramadan/2031', { method: 'DELETE', as: 'admin', params: { year: '2031' } });
    expect(del.status).toBe(200);
  });
});

describe('users', () => {
  it('searches users and changes roles (never the last / own admin)', async () => {
    const list = await call<{ items: { email: string }[] }>(usersRoute, '/api/v1/admin/users?q=customer3', { as: 'admin' });
    expect(list.body.items.map((u) => u.email)).toEqual(['customer3@ordery.local']);
    const owners = await call<{ items: { businesses: unknown[] }[] }>(usersRoute, '/api/v1/admin/users?kind=owner', { as: 'admin' });
    expect(owners.body.items.length).toBeGreaterThanOrEqual(3);

    const adminId = await userId('admin@ordery.local');
    const self = await call<ErrorBody>(userPatchRoute, `/api/v1/admin/users/${adminId}`, {
      method: 'PATCH',
      as: 'admin',
      params: { userId: adminId },
      body: { role: 'customer' },
    });
    expect(self.status).toBe(409);

    const id = await userId('customer3@ordery.local');
    const promote = await call<{ role: string }>(userPatchRoute, `/api/v1/admin/users/${id}`, { method: 'PATCH', as: 'admin', params: { userId: id }, body: { role: 'admin' } });
    expect(promote.body.role).toBe('admin');
    const demote = await call<{ role: string }>(userPatchRoute, `/api/v1/admin/users/${id}`, { method: 'PATCH', as: 'admin', params: { userId: id }, body: { role: 'customer' } });
    expect(demote.body.role).toBe('customer');
  });

  it('exports a user as a JSON download and deletes a customer; owners are refused', async () => {
    const signUp = await auth.api.signUpEmail({ body: { name: 'Temp Admin Test', email: 'temp.admin.test@ordery.local', password: 'Temp1234!x' } });
    const id = signUp.user.id;
    const exp = await call<{ format: string; profile: { email: string } }>(userExportRoute, `/api/v1/admin/users/${id}/export`, {
      as: 'admin',
      params: { userId: id },
    });
    expect(exp.status).toBe(200);
    expect(exp.headers.get('content-disposition')).toContain('attachment');
    expect(exp.body.format).toBe('ordery-account-export/1');
    expect(exp.body.profile.email).toBe('temp.admin.test@ordery.local');

    const del = await call<{ deleted: boolean }>(userDeleteRoute, `/api/v1/admin/users/${id}`, { method: 'DELETE', as: 'admin', params: { userId: id } });
    expect(del.status).toBe(200);
    expect(await prisma.user.findUnique({ where: { id } })).toBeNull();
    expect(await prisma.auditLog.count({ where: { action: 'user.admin_delete', entityId: id } })).toBe(1);

    const ownerId = await userId('owner3@ordery.local');
    const owner = await call<ErrorBody>(userDeleteRoute, `/api/v1/admin/users/${ownerId}`, { method: 'DELETE', as: 'admin', params: { userId: ownerId } });
    expect(owner.status).toBe(409);
    expect(owner.body.error.details?.reason).toBe('owns_business');
  });
});

describe('audit log', () => {
  it('filters by action prefix and entity', async () => {
    const res = await call<{ items: { action: string; entity: string }[]; entities: { entity: string }[] }>(
      auditRoute,
      '/api/v1/admin/audit?action=venue.&limit=50',
      { as: 'admin' },
    );
    expect(res.status).toBe(200);
    expect(res.body.items.length).toBeGreaterThan(0);
    expect(res.body.items.every((r) => r.action.startsWith('venue.'))).toBe(true);
    expect(res.body.entities.map((e) => e.entity)).toContain('venue');

    const byEntity = await call<{ items: { entity: string; entityId: string }[] }>(auditRoute, `/api/v1/admin/audit?entity=venue&entityId=seed_venue_03`, {
      as: 'admin',
    });
    expect(byEntity.body.items.length).toBeGreaterThanOrEqual(2);
    expect(byEntity.body.items.every((r) => r.entityId === 'seed_venue_03')).toBe(true);
  });
});
