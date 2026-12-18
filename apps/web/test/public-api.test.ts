import { prisma } from '@ordery/db';
import { SEED_MAIN_VENUE } from '@ordery/db/seed-constants';
import {
  PROFANITY_WORDS,
  getOpenStatus,
  type HomeFeed,
  type QrContext,
  type ReviewDto,
  type VenueCard,
  type VenueDetail,
} from '@ordery/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { POST as analyticsPost } from '@/app/api/v1/analytics/route';
import { POST as followPost } from '@/app/api/v1/follows/route';
import { DELETE as unfollowDelete } from '@/app/api/v1/follows/[venueId]/route';
import { POST as favoritePost } from '@/app/api/v1/favorites/route';
import { GET as homeGet } from '@/app/api/v1/home/route';
import { DELETE as meDelete } from '@/app/api/v1/me/route';
import { GET as qrGet } from '@/app/api/v1/q/[qrToken]/route';
import { POST as reviewPost } from '@/app/api/v1/reviews/route';
import { PATCH as reviewPatch } from '@/app/api/v1/reviews/[id]/route';
import { GET as venueGet } from '@/app/api/v1/venues/[slug]/route';
import { GET as venueReviewsGet } from '@/app/api/v1/venues/[slug]/reviews/route';
import { GET as venuesGet } from '@/app/api/v1/venues/route';
import { auth } from '@/server/auth/auth';
import { call, type ErrorBody } from './helpers';

/** Same reference time as the seed of the test database (test/global-setup.ts). */
const SEED_NOW = new Date('2026-11-18T09:30:00.000Z');
const at = (date: Date) => ({ 'x-ordery-now': date.toISOString() });
const LAC2 = { lat: 36.8456, lng: 10.2738 };

type SearchBody = { items: VenueCard[]; nextCursor: string | null; total: number };

describe('GET /venues — search and ranking', () => {
  it('finds venues through menu items and returns the matched items with their price', async () => {
    const res = await call<SearchBody>(venuesGet, '/api/v1/venues?q=ojja&limit=50', {
      headers: at(SEED_NOW),
    });
    expect(res.status).toBe(200);
    const expected = await prisma.venue.count({
      where: {
        status: 'published',
        menus: {
          some: { sections: { some: { items: { some: { searchText: { contains: 'ojja' } } } } } },
        },
      },
    });
    expect(res.body.total).toBeGreaterThanOrEqual(expected);
    expect(expected).toBeGreaterThan(0);
    const withItems = res.body.items.filter((c) => c.matchedItems?.length);
    expect(withItems.length).toBe(expected);
    for (const card of withItems) {
      for (const item of card.matchedItems ?? []) {
        expect(item.name.toLowerCase()).toContain('ojja');
        expect(Number.isInteger(item.priceMillimes)).toBe(true);
      }
    }
  });

  it('is accent-insensitive and matches venue names', async () => {
    const res = await call<SearchBody>(venuesGet, '/api/v1/venues?q=CAFE%20JASMIN', {
      headers: at(SEED_NOW),
    });
    expect(res.body.items[0]?.id).toBe(SEED_MAIN_VENUE.id);
  });

  it('openNow only returns venues open at ctx.now (shared engine, Africa/Tunis)', async () => {
    // 00:30 in Tunis: only venues whose hours run past midnight.
    const night = new Date('2026-11-18T23:30:00.000Z');
    const all = await call<SearchBody>(venuesGet, '/api/v1/venues?limit=50', {
      headers: at(night),
    });
    const open = await call<SearchBody>(venuesGet, '/api/v1/venues?limit=50&openNow=true', {
      headers: at(night),
    });
    expect(open.body.items.length).toBeGreaterThan(0);
    expect(open.body.total).toBeLessThan(all.body.total);
    for (const card of open.body.items) expect(card.openStatus.isOpen).toBe(true);
    // Cross-check one result against the engine directly.
    const first = open.body.items[0]!;
    const weekly = await prisma.openingHours.findMany({ where: { venueId: first.id } });
    expect(getOpenStatus({ weekly, now: night }).isOpen).toBe(true);
    const closed = all.body.items.filter((c) => !c.openStatus.isOpen).map((c) => c.id);
    expect(open.body.items.some((c) => closed.includes(c.id))).toBe(false);
  });

  it('pins the live top_search boost of the area on top, labelled sponsored, never for other sorts', async () => {
    const boost = await prisma.boost.findUniqueOrThrow({ where: { id: 'seed_boost_2' } });
    expect(boost.type).toBe('top_search');
    const now = new Date(Math.max(boost.startsAt.getTime() + 60_000, SEED_NOW.getTime()));
    const url = `/api/v1/venues?lat=${LAC2.lat}&lng=${LAC2.lng}&limit=20`;
    const res = await call<SearchBody>(venuesGet, url, { headers: at(now) });
    expect(res.body.items[0]).toMatchObject({
      id: boost.venueId,
      sponsored: true,
      boostId: boost.id,
    });
    expect(res.body.items.filter((c) => c.sponsored).length).toBeLessThanOrEqual(2);

    const byDistance = await call<SearchBody>(venuesGet, `${url}&sort=distance`, {
      headers: at(now),
    });
    expect(byDistance.body.items.some((c) => c.sponsored)).toBe(false);
    const distances = byDistance.body.items.map((c) => c.distanceMeters ?? 0);
    expect([...distances].sort((a, b) => a - b)).toEqual(distances);

    const after = await call<SearchBody>(venuesGet, url, {
      headers: at(new Date(boost.endsAt.getTime() + 1000)),
    });
    expect(after.body.items.some((c) => c.boostId === boost.id)).toBe(false);
  });

  it('paginates with an opaque cursor without duplicates', async () => {
    const first = await call<SearchBody>(venuesGet, '/api/v1/venues?limit=10', {
      headers: at(SEED_NOW),
    });
    expect(first.body.nextCursor).toBeTruthy();
    const second = await call<SearchBody>(
      venuesGet,
      `/api/v1/venues?limit=10&cursor=${first.body.nextCursor}`,
      {
        headers: at(SEED_NOW),
      },
    );
    const ids = new Set(first.body.items.map((c) => c.id));
    expect(second.body.items.every((c) => !ids.has(c.id))).toBe(true);
  });

  it('bbox (map viewport) accepts both coordinate orders', async () => {
    const a = await call<SearchBody>(
      venuesGet,
      '/api/v1/venues?bbox=36.80,10.15,36.90,10.35&limit=50',
      { headers: at(SEED_NOW) },
    );
    const b = await call<SearchBody>(
      venuesGet,
      '/api/v1/venues?bbox=10.15,36.80,10.35,36.90&limit=50',
      { headers: at(SEED_NOW) },
    );
    expect(a.status).toBe(200);
    expect(a.body.total).toBeGreaterThan(0);
    expect(b.body.total).toBe(a.body.total);
  });
});

describe('GET /home', () => {
  it('serves featured boosts as sponsored cards and a sponsored banner for the area', async () => {
    const boost = await prisma.boost.findUniqueOrThrow({ where: { id: 'seed_boost_1' } });
    const venue = await prisma.venue.findUniqueOrThrow({ where: { id: boost.venueId } });
    const now = new Date(Math.max(boost.startsAt.getTime() + 60_000, SEED_NOW.getTime()));
    const before = boost.impressions;
    const res = await call<HomeFeed>(homeGet, `/api/v1/home?lat=${venue.lat}&lng=${venue.lng}`, {
      headers: at(now),
    });
    expect(res.status).toBe(200);
    expect(res.body.featured.length).toBeGreaterThan(0);
    for (const card of res.body.featured) expect(card.sponsored).toBe(true);
    expect(res.body.featured.map((c) => c.boostId)).toContain(boost.id);
    expect(res.body.banner?.sponsored ?? true).toBe(true);
    for (const card of res.body.openNow) expect(card.openStatus.isOpen).toBe(true);
    // Impressions are recorded asynchronously.
    await new Promise((r) => setTimeout(r, 300));
    const after = await prisma.boost.findUniqueOrThrow({ where: { id: boost.id } });
    expect(after.impressions).toBeGreaterThan(before);

    const ended = await call<HomeFeed>(homeGet, `/api/v1/home?lat=${venue.lat}&lng=${venue.lng}`, {
      headers: at(new Date(boost.endsAt.getTime() + 1000)),
    });
    expect(ended.body.featured.map((c) => c.boostId)).not.toContain(boost.id);
  });
});

describe('GET /venues/:slug and /q/:token', () => {
  it('returns the profile with today status and viewer flags', async () => {
    const res = await call<VenueDetail>(venueGet, `/api/v1/venues/${SEED_MAIN_VENUE.slug}`, {
      as: 'customer',
      params: { slug: SEED_MAIN_VENUE.slug },
      headers: at(SEED_NOW),
    });
    expect(res.status).toBe(200);
    expect(res.body.hours.length).toBeGreaterThan(0);
    expect(res.body.viewer).toBeDefined();
    expect(res.body.ordering.enabled).toBe(true);
    expect(res.body.showBranding).toBe(false);
  });

  it('resolves table and venue QR tokens', async () => {
    const table = await call<QrContext>(
      qrGet,
      `/api/v1/q/${SEED_MAIN_VENUE.tableT1.qrToken}?track=0`,
      {
        params: { qrToken: SEED_MAIN_VENUE.tableT1.qrToken },
      },
    );
    expect(table.body).toMatchObject({
      venueId: SEED_MAIN_VENUE.id,
      table: { label: 'T1', zone: 'Terrasse' },
      orderingEnabled: true,
    });
    const venue = await call<QrContext>(qrGet, `/api/v1/q/${SEED_MAIN_VENUE.qrToken}?track=0`, {
      params: { qrToken: SEED_MAIN_VENUE.qrToken },
    });
    expect(venue.body.table).toBeNull();
    const unknown = await call<ErrorBody>(qrGet, '/api/v1/q/doesnotexist000000000000', {
      params: { qrToken: 'doesnotexist000000000000' },
    });
    expect(unknown.status).toBe(404);
  });
});

describe('POST /analytics', () => {
  it('increments boost counters only for boosts of the event venue', async () => {
    const boost = await prisma.boost.findUniqueOrThrow({ where: { id: 'seed_boost_2' } });
    const res = await call<{ accepted: number }>(analyticsPost, '/api/v1/analytics', {
      method: 'POST',
      body: {
        events: [
          {
            venueId: boost.venueId,
            type: 'boost_click',
            source: 'app',
            meta: { boostId: boost.id },
          },
          {
            venueId: SEED_MAIN_VENUE.id,
            type: 'boost_click',
            source: 'app',
            meta: { boostId: boost.id },
          },
          { venueId: SEED_MAIN_VENUE.id, type: 'menu_view', source: 'web' },
        ],
      },
    });
    expect(res.status).toBe(202);
    expect(res.body.accepted).toBe(3);
    const after = await prisma.boost.findUniqueOrThrow({ where: { id: boost.id } });
    expect(after.clicks).toBe(boost.clicks + 1);
  });

  it('rejects batches over 50 events', async () => {
    const events = Array.from({ length: 51 }, () => ({
      venueId: SEED_MAIN_VENUE.id,
      type: 'menu_view',
      source: 'web',
    }));
    const res = await call<ErrorBody>(analyticsPost, '/api/v1/analytics', {
      method: 'POST',
      body: { events },
    });
    expect(res.status).toBe(422);
  });
});

async function unreviewedVenues(
  userEmail: string,
  count: number,
): Promise<{ id: string; slug: string }[]> {
  const user = await prisma.user.findUniqueOrThrow({ where: { email: userEmail } });
  return prisma.venue.findMany({
    where: {
      status: 'published',
      reviews: { none: { userId: user.id } },
      business: { ownerId: { not: user.id } },
    },
    orderBy: { id: 'desc' },
    take: count,
    select: { id: true, slug: true },
  });
}

describe('reviews', () => {
  const reviewerEmail = `reviewer-${Date.now()}@ordery.local`;
  let reviewer: Record<string, string> = {};
  beforeAll(async () => {
    const res = await auth.api.signUpEmail({
      body: { name: 'Lina Haddad', email: reviewerEmail, password: 'Review1234!' },
    });
    reviewer = { authorization: `Bearer ${res.token}` };
  });

  it('one review per venue, rating recompute, profanity and burst flags', async () => {
    const venues = await unreviewedVenues(reviewerEmail, 4);
    const [v1, v2, v3, v4] = venues as [
      (typeof venues)[number],
      (typeof venues)[number],
      (typeof venues)[number],
      (typeof venues)[number],
    ];
    const now = new Date(SEED_NOW.getTime() + 3_600_000);
    const before = await prisma.venue.findUniqueOrThrow({ where: { id: v1.id } });

    type Write = { review: ReviewDto; moderation: string | null };
    const created = await call<Write>(reviewPost, '/api/v1/reviews', {
      method: 'POST',
      headers: { ...reviewer, ...at(now) },
      body: { venueId: v1.id, rating: 5, food: 4, text: 'Excellent capucin et service rapide.' },
    });
    expect(created.status).toBe(201);
    expect(created.body.moderation).toBeNull();
    expect(created.body.review.status).toBe('visible');
    const after = await prisma.venue.findUniqueOrThrow({ where: { id: v1.id } });
    expect(after.reviewCount).toBe(before.reviewCount + 1);
    const agg = await prisma.review.aggregate({
      where: { venueId: v1.id, status: 'visible' },
      _avg: { rating: true },
    });
    expect(after.avgRating).toBeCloseTo(agg._avg.rating ?? 0, 2);

    const duplicate = await call<ErrorBody>(reviewPost, '/api/v1/reviews', {
      method: 'POST',
      headers: { ...reviewer, ...at(now) },
      body: { venueId: v1.id, rating: 3 },
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.details).toMatchObject({ reviewId: created.body.review.id });

    const rude = await call<Write>(reviewPost, '/api/v1/reviews', {
      method: 'POST',
      headers: { ...reviewer, ...at(now) },
      body: { venueId: v2.id, rating: 1, text: `Service ${PROFANITY_WORDS[0]} vraiment` },
    });
    expect(rude.body.moderation).toBe('profanity');
    expect(rude.body.review.status).toBe('flagged');
    const v2Row = await prisma.venue.findUniqueOrThrow({ where: { id: v2.id } });
    const v2Visible = await prisma.review.count({ where: { venueId: v2.id, status: 'visible' } });
    expect(v2Row.reviewCount).toBe(v2Visible);
    const list = await call<{ items: ReviewDto[]; myReview: ReviewDto | null }>(
      venueReviewsGet,
      `/api/v1/venues/${v2.slug}/reviews`,
      { headers: reviewer, params: { slug: v2.slug } },
    );
    expect(list.body.items.some((r) => r.id === rude.body.review.id)).toBe(false);
    expect(list.body.myReview?.id).toBe(rude.body.review.id);

    // Cleaning the text puts the review back online.
    const cleaned = await call<Write>(reviewPatch, `/api/v1/reviews/${rude.body.review.id}`, {
      method: 'PATCH',
      headers: { ...reviewer, ...at(now) },
      params: { id: rude.body.review.id },
      body: { rating: 2, text: 'Service lent ce jour-là.' },
    });
    expect(cleaned.body.review.status).toBe('visible');

    const third = await call<Write>(reviewPost, '/api/v1/reviews', {
      method: 'POST',
      headers: { ...reviewer, ...at(now) },
      body: { venueId: v3.id, rating: 4 },
    });
    expect(third.body.review.status).toBe('visible');
    // 4th review within 10 minutes → burst flag.
    const fourth = await call<Write>(reviewPost, '/api/v1/reviews', {
      method: 'POST',
      headers: { ...reviewer, ...at(now) },
      body: { venueId: v4.id, rating: 5 },
    });
    expect(fourth.body.moderation).toBe('burst');
    expect(fourth.body.review.status).toBe('flagged');
  });

  it('refuses photos that were not uploaded through /uploads', async () => {
    const [venue] = await unreviewedVenues(reviewerEmail, 1);
    const res = await call<ErrorBody>(reviewPost, '/api/v1/reviews', {
      method: 'POST',
      headers: { ...reviewer, ...at(new Date(SEED_NOW.getTime() + 7_200_000)) },
      body: {
        venueId: venue!.id,
        rating: 4,
        photos: [
          {
            thumb: 'https://evil.example/a.jpg',
            card: 'https://evil.example/a.jpg',
            full: 'https://evil.example/a.jpg',
          },
        ],
      },
    });
    expect(res.status).toBe(422);
  });

  it('owners cannot review their own venue', async () => {
    const res = await call<ErrorBody>(reviewPost, '/api/v1/reviews', {
      method: 'POST',
      as: 'owner1',
      body: { venueId: SEED_MAIN_VENUE.id, rating: 5 },
    });
    expect(res.status).toBe(403);
  });
});

describe('DELETE /me — account deletion', () => {
  it('anonymizes reviews, removes personal data and keeps follower counts right', async () => {
    const email = `delete-me-${Date.now()}@ordery.local`;
    const signUp = await auth.api.signUpEmail({
      body: { name: 'Sami Trabelsi', email, password: 'Delete1234!' },
    });
    const token = signUp.token!;
    const headers = { authorization: `Bearer ${token}` };
    const [venue] = await unreviewedVenues(email, 1);
    const followersBefore = (await prisma.venue.findUniqueOrThrow({ where: { id: venue!.id } }))
      .followerCount;

    const review = await call<{ review: ReviewDto }>(reviewPost, '/api/v1/reviews', {
      method: 'POST',
      headers,
      body: { venueId: venue!.id, rating: 4, text: 'Très bon thé aux pignons.' },
    });
    expect(review.status).toBe(201);
    expect(
      (
        await call(favoritePost, '/api/v1/favorites', {
          method: 'POST',
          headers,
          body: { venueId: venue!.id },
        })
      ).status,
    ).toBe(200);
    const followed = await call<{ followerCount: number }>(followPost, '/api/v1/follows', {
      method: 'POST',
      headers,
      body: { venueId: venue!.id },
    });
    expect(followed.body.followerCount).toBe(followersBefore + 1);
    // Following twice is idempotent.
    const again = await call<{ followerCount: number }>(followPost, '/api/v1/follows', {
      method: 'POST',
      headers,
      body: { venueId: venue!.id },
    });
    expect(again.body.followerCount).toBe(followersBefore + 1);

    const refused = await call<ErrorBody>(meDelete, '/api/v1/me', {
      method: 'DELETE',
      headers,
      body: {},
    });
    expect(refused.status).toBe(422);
    const deleted = await call(meDelete, '/api/v1/me', {
      method: 'DELETE',
      headers,
      body: { confirm: true },
    });
    expect(deleted.status).toBe(200);

    expect(await prisma.user.findUnique({ where: { email } })).toBeNull();
    const kept = await prisma.review.findUniqueOrThrow({ where: { id: review.body.review.id } });
    expect(kept.userId).toBeNull();
    expect(kept.text).toBe('Très bon thé aux pignons.');
    expect((await prisma.venue.findUniqueOrThrow({ where: { id: venue!.id } })).followerCount).toBe(
      followersBefore,
    );

    const list = await call<{ items: ReviewDto[] }>(
      venueReviewsGet,
      `/api/v1/venues/${venue!.slug}/reviews?limit=50`,
      {
        params: { slug: venue!.slug },
        headers: { 'accept-language': 'en' },
      },
    );
    const anon = list.body.items.find((r) => r.id === review.body.review.id);
    expect(anon?.author).toEqual({ id: null, name: 'Deleted user', avatar: null });
  });

  it('refuses while the user owns a business', async () => {
    const res = await call<ErrorBody>(meDelete, '/api/v1/me', {
      method: 'DELETE',
      as: 'owner3',
      body: { confirm: true },
    });
    expect(res.status).toBe(409);
    expect(res.body.error.details).toMatchObject({ reason: 'owns_business' });
  });

  it('unfollow is idempotent', async () => {
    const res = await call<{ following: boolean }>(
      unfollowDelete,
      `/api/v1/follows/${SEED_MAIN_VENUE.id}`,
      {
        method: 'DELETE',
        as: 'customer',
        params: { venueId: SEED_MAIN_VENUE.id },
      },
    );
    expect(res.status).toBe(200);
    expect(res.body.following).toBe(false);
  });
});

describe('events, notifications, push tokens, helpful votes', () => {
  it('lists each event once with its next occurrence inside the window', async () => {
    const { GET } = await import('@/app/api/v1/events/route');
    const res = await call<{
      items: {
        id: string;
        startsAt: string;
        endsAt: string;
        rrule: string | null;
        sponsored: boolean;
      }[];
      from: string;
      to: string;
    }>(GET, '/api/v1/events?limit=50', { headers: at(SEED_NOW) });
    expect(res.status).toBe(200);
    const ids = res.body.items.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(res.body.items.some((e) => e.rrule)).toBe(true);
    for (const e of res.body.items) {
      expect(Date.parse(e.endsAt)).toBeGreaterThan(Date.parse(res.body.from));
      expect(Date.parse(e.startsAt)).toBeLessThan(Date.parse(res.body.to));
    }
    const firstPlain = res.body.items.findIndex((e) => !e.sponsored);
    expect(res.body.items.slice(firstPlain).some((e) => e.sponsored)).toBe(false);
  });

  it('inbox: list, unread count, mark all read', async () => {
    const list = await import('@/app/api/v1/notifications/route');
    const read = await import('@/app/api/v1/notifications/read/route');
    const count = await import('@/app/api/v1/notifications/unread-count/route');
    const page = await call<{ items: unknown[]; unread: number }>(
      list.GET,
      '/api/v1/notifications',
      { as: 'customer' },
    );
    expect(page.status).toBe(200);
    const marked = await call<{ unread: number }>(read.POST, '/api/v1/notifications/read', {
      method: 'POST',
      as: 'customer',
      body: {},
    });
    expect(marked.body.unread).toBe(0);
    const badge = await call<{ unread: number }>(count.GET, '/api/v1/notifications/unread-count', {
      as: 'customer',
    });
    expect(badge.body.unread).toBe(0);
  });

  it('registers and unregisters a push token', async () => {
    const { POST, DELETE } = await import('@/app/api/v1/push-tokens/route');
    const token = `ExponentPushToken[test-${Date.now()}]`;
    const reg = await call(POST, '/api/v1/push-tokens', {
      method: 'POST',
      as: 'customer',
      body: { token, platform: 'android' },
    });
    expect(reg.status).toBe(201);
    expect(await prisma.pushToken.count({ where: { token } })).toBe(1);
    const del = await call<{ removed: number }>(DELETE, '/api/v1/push-tokens', {
      method: 'DELETE',
      as: 'customer',
      body: { token },
    });
    expect(del.body.removed).toBe(1);
  });

  it('helpful votes keep helpfulCount exact and cannot target your own review', async () => {
    const { POST } = await import('@/app/api/v1/reviews/[id]/helpful/route');
    const customer = await prisma.user.findUniqueOrThrow({
      where: { email: 'customer1@ordery.local' },
    });
    const target = await prisma.review.findFirstOrThrow({
      where: {
        status: 'visible',
        userId: { not: customer.id },
        NOT: { userId: null },
        helpfuls: { none: { userId: customer.id } },
      },
    });
    const yes = await call<{ helpfulCount: number }>(POST, `/api/v1/reviews/${target.id}/helpful`, {
      method: 'POST',
      as: 'customer',
      params: { id: target.id },
      body: { helpful: true },
    });
    expect(yes.body.helpfulCount).toBe(target.helpfulCount + 1);
    const twice = await call<{ helpfulCount: number }>(
      POST,
      `/api/v1/reviews/${target.id}/helpful`,
      {
        method: 'POST',
        as: 'customer',
        params: { id: target.id },
        body: { helpful: true },
      },
    );
    expect(twice.body.helpfulCount).toBe(target.helpfulCount + 1);
    const own = await prisma.review.findFirstOrThrow({
      where: { userId: customer.id, status: 'visible' },
    });
    const refused = await call(POST, `/api/v1/reviews/${own.id}/helpful`, {
      method: 'POST',
      as: 'customer',
      params: { id: own.id },
      body: { helpful: true },
    });
    expect(refused.status).toBe(403);
  });
});

describe('OpenAPI', () => {
  it('documents every public / customer route without skipping any', async () => {
    const { buildOpenApiDocument, discoverRoutes } = await import('@/server/openapi');
    const files = [
      'v1/venues/route.ts',
      'v1/venues/[slug]/route.ts',
      'v1/venues/[slug]/menu/route.ts',
      'v1/venues/[slug]/reviews/route.ts',
      'v1/venues/[slug]/events/route.ts',
      'v1/events/route.ts',
      'v1/events/[id]/route.ts',
      'v1/home/route.ts',
      'v1/q/[qrToken]/route.ts',
      'v1/analytics/route.ts',
      'v1/favorites/route.ts',
      'v1/favorites/[venueId]/route.ts',
      'v1/follows/route.ts',
      'v1/follows/[venueId]/route.ts',
      'v1/reviews/route.ts',
      'v1/reviews/[id]/route.ts',
      'v1/reviews/[id]/helpful/route.ts',
      'v1/reviews/[id]/report/route.ts',
      'v1/me/route.ts',
      'v1/me/reviews/route.ts',
      'v1/me/favorites/route.ts',
      'v1/me/follows/route.ts',
      'v1/me/export/route.ts',
      'v1/notifications/route.ts',
      'v1/notifications/read/route.ts',
      'v1/notifications/unread-count/route.ts',
      'v1/push-tokens/route.ts',
      'v1/search/suggest/route.ts',
    ];
    const modules: Record<string, Record<string, unknown>> = {};
    for (const file of files)
      modules[`./${file}`] = (await import(`../src/app/api/${file}`)) as Record<string, unknown>;
    const doc = buildOpenApiDocument(discoverRoutes(modules), 'http://localhost:3000') as {
      paths: Record<string, unknown>;
      'x-skipped-routes'?: unknown[];
    };
    expect(doc['x-skipped-routes']).toBeUndefined();
    expect(Object.keys(doc.paths)).toEqual(
      expect.arrayContaining(['/api/v1/venues', '/api/v1/venues/{slug}/menu', '/api/v1/home']),
    );
    expect(Object.keys(doc.paths).length).toBe(files.length);
  });
});
