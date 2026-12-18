/**
 * Security and privacy regressions: stored files and image URLs belong to their uploader, the
 * server only reads images from its own storage, staff invitations need the link, reports from
 * new accounts do not hide reviews, account deletion leaves no address behind, request bodies are
 * capped, auth limits use the shared limiter, and an owner can delete their business.
 */
import { prisma } from '@ordery/db';
import { afterEach, describe, expect, it } from 'vitest';
import { POST as analyticsRoute } from '@/app/api/v1/analytics/route';
import { DELETE as deleteBusinessRoute } from '@/app/api/v1/biz/businesses/[businessId]/route';
import { DELETE as deletePhoto } from '@/app/api/v1/biz/photos/[photoId]/route';
import { PATCH as patchVenue } from '@/app/api/v1/biz/venues/[venueId]/route';
import { POST as createPhoto } from '@/app/api/v1/biz/venues/[venueId]/photos/route';
import { POST as inviteStaff } from '@/app/api/v1/biz/venues/[venueId]/staff/route';
import { DELETE as meDelete, PATCH as mePatch } from '@/app/api/v1/me/route';
import { POST as reportRoute } from '@/app/api/v1/reviews/[id]/report/route';
import { POST as reviewPost } from '@/app/api/v1/reviews/route';
import { POST as acceptInviteRoute } from '@/app/api/v1/staff-invites/accept/route';
import { route } from '@/server/api';
import { AUTH_RATE_LIMITS, authRateLimitResponse } from '@/server/auth/rate-limit';
import { logoForPdf } from '@/server/physical-menu/content';
import { DELETED_ACTOR_LABEL } from '@/server/public/account';
import { MemoryRateLimiter, setRateLimiter } from '@/server/rate-limit';
import { JSON_BODY_MAX_BYTES } from '@/server/route';
import { MemoryStorage, keyFromUrl, readImageBytes, setStorage } from '@/server/storage';
import { z } from 'zod';
import { blobStoreHost, remotePatterns } from '../image-hosts.mjs';
import { bearer, newOwner, signUp } from './biz-helpers';
import { ORIGIN, call, uploadedImage, type ErrorBody } from './helpers';

const DAY = 86_400_000;
const at = (d: Date) => ({ 'x-ordery-now': d.toISOString() });

afterEach(() => {
  setStorage(null);
  setRateLimiter(null);
});

/** Puts the three renditions of an uploaded image in the (memory) storage; returns their keys. */
async function storeFiles(storage: MemoryStorage, image: { thumb: string; card: string; full: string }) {
  const keys = [image.thumb, image.card, image.full].map((url) => keyFromUrl(url)!);
  for (const key of keys) await storage.put(key, Buffer.from('x'), { contentType: 'image/webp' });
  return keys;
}

describe('stored files belong to their uploader', () => {
  it('maps only our own URLs to storage keys', () => {
    expect(keyFromUrl(`${ORIGIN}/api/files/cover/2026/11/abc-card.webp`)).toBe('cover/2026/11/abc-card.webp');
    expect(keyFromUrl('/api/files/cover/2026/11/abc-card.webp')).toBe('cover/2026/11/abc-card.webp');
    expect(keyFromUrl('https://elsewhere.example/api/files/cover/2026/11/abc-card.webp')).toBeNull();
    expect(keyFromUrl(`${ORIGIN}.elsewhere.example/api/files/cover/2026/11/abc-card.webp`)).toBeNull();
  });

  it('refuses a gallery photo, cover or logo that the venue did not upload', async () => {
    const victim = await newOwner('premium', 'Victim Café');
    const other = await newOwner('premium', 'Other Café');
    const theirs = await uploadedImage(victim.userId, 'cover');
    const path = `/api/v1/biz/venues/${other.venueId}`;
    const params = { venueId: other.venueId };
    const external = { thumb: 'https://x.example/a.webp', card: 'https://x.example/a.webp', full: 'https://x.example/a.webp' };
    for (const image of [theirs, external]) {
      const photo = await call<ErrorBody>(createPhoto, `${path}/photos`, other.as({ method: 'POST', params, body: { image } }));
      expect(photo.status).toBe(422);
      expect(photo.body.error.details).toMatchObject({ fieldErrors: { image: ['image_not_uploaded'] } });
      const patch = await call<ErrorBody>(patchVenue, path, other.as({ method: 'PATCH', params, body: { logo: image } }));
      expect(patch.status).toBe(422);
    }
    // Their own upload is accepted, and sending the stored value back unchanged stays fine.
    const own = await uploadedImage(other.userId, 'logo');
    expect((await call(patchVenue, path, other.as({ method: 'PATCH', params, body: { logo: own } }))).status).toBe(200);
    expect((await call(patchVenue, path, other.as({ method: 'PATCH', params, body: { logo: own, name: 'Other Café 2' } }))).status).toBe(200);
  });

  it('deleting a gallery photo removes the venue’s own files and never anybody else’s', async () => {
    const storage = new MemoryStorage();
    setStorage(storage);
    const victim = await newOwner('premium', 'Victim Bistro');
    const other = await newOwner('premium', 'Other Bistro');
    const theirs = await uploadedImage(victim.userId, 'cover');
    const theirKeys = await storeFiles(storage, theirs);
    const own = await uploadedImage(other.userId);
    const ownKeys = await storeFiles(storage, own);

    // A row that points at somebody else's files (written before the check existed).
    const legacy = await prisma.photo.create({ data: { venueId: other.venueId, url: theirs, order: 0 } });
    const gone = await call(deletePhoto, `/api/v1/biz/photos/${legacy.id}`, other.as({ method: 'DELETE', params: { photoId: legacy.id } }));
    expect(gone.status).toBe(204);
    for (const key of theirKeys) expect(await storage.get(key)).not.toBeNull();

    const params = { venueId: other.venueId };
    const created = await call<{ id: string }>(createPhoto, `/api/v1/biz/venues/${other.venueId}/photos`, other.as({ method: 'POST', params, body: { image: own } }));
    expect(created.status).toBe(201);
    const removed = await call(deletePhoto, `/api/v1/biz/photos/${created.body.id}`, other.as({ method: 'DELETE', params: { photoId: created.body.id } }));
    expect(removed.status).toBe(204);
    for (const key of ownKeys) expect(await storage.get(key)).toBeNull();
    for (const key of theirKeys) expect(await storage.get(key)).not.toBeNull();
  });

  it('review photos and avatars must be the caller’s own uploads', async () => {
    const reviewer = await signUp('Photo Reviewer');
    const venue = await prisma.venue.findFirstOrThrow({ where: { status: 'published' }, orderBy: { id: 'desc' }, select: { id: true } });
    const mine = await uploadedImage(reviewer.userId, 'review');
    const lookalike = { ...mine, full: 'https://elsewhere.example/api/files/review/2026/11/abc-full.webp' };
    const refused = await call<ErrorBody>(reviewPost, '/api/v1/reviews', bearer(reviewer.token)({ method: 'POST', body: { venueId: venue.id, rating: 4, photos: [lookalike] } }));
    expect(refused.status).toBe(422);
    expect(refused.body.error.details).toMatchObject({ fieldErrors: { photos: ['photo_not_uploaded'] } });
    const accepted = await call(reviewPost, '/api/v1/reviews', bearer(reviewer.token)({ method: 'POST', body: { venueId: venue.id, rating: 4, photos: [mine] } }));
    expect(accepted.status).toBe(201);

    const as = bearer(reviewer.token);
    for (const avatar of ['https://elsewhere.example/a.png', 'https://elsewhere.example/api/files/avatar/2026/11/abc-card.webp']) {
      expect((await call(mePatch, '/api/v1/me', as({ method: 'PATCH', body: { avatar } }))).status).toBe(422);
    }
    const someoneElse = await uploadedImage((await signUp()).userId, 'avatar');
    expect((await call(mePatch, '/api/v1/me', as({ method: 'PATCH', body: { avatar: someoneElse.card } }))).status).toBe(422);
    const avatar = await uploadedImage(reviewer.userId, 'avatar');
    const ok = await call<{ avatar: string }>(mePatch, '/api/v1/me', as({ method: 'PATCH', body: { avatar: avatar.card } }));
    expect(ok.status).toBe(200);
    expect(ok.body.avatar).toBe(avatar.card);
  });
});

describe('server-side image reads', () => {
  it('reads our own files from storage and requests nothing but the seed placeholder host', async () => {
    const storage = new MemoryStorage();
    setStorage(storage);
    await storage.put('logo/2026/11/abc-card.webp', Buffer.from('stored'), { contentType: 'image/webp' });
    const requested: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      requested.push(url);
      if (url === 'https://picsum.photos/seed/a/600/600') {
        return new Response(null, { status: 302, headers: { location: 'https://fastly.picsum.photos/id/1/600/600.jpg' } });
      }
      if (url === 'https://picsum.photos/seed/b/600/600') {
        return new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data/' } });
      }
      return new Response('image-bytes');
    }) as typeof fetch;

    expect((await readImageBytes(`${ORIGIN}/api/files/logo/2026/11/abc-card.webp`, { fetchImpl }))?.toString()).toBe('stored');
    for (const url of [
      'http://169.254.169.254/latest/meta-data/',
      'http://localhost:5432/',
      'https://internal.example/logo.png',
      'http://picsum.photos/seed/a/600/600',
      'https://picsum.photos:8443/seed/a/600/600',
      'https://picsum.photos.elsewhere.example/a.png',
    ]) {
      expect(await readImageBytes(url, { fetchImpl })).toBeNull();
    }
    expect(requested).toEqual([]);

    expect((await readImageBytes('https://picsum.photos/seed/a/600/600', { fetchImpl }))?.toString()).toBe('image-bytes');
    // A redirect that leaves the allowed hosts is not followed.
    expect(await readImageBytes('https://picsum.photos/seed/b/600/600', { fetchImpl })).toBeNull();
    expect(requested).toEqual([
      'https://picsum.photos/seed/a/600/600',
      'https://fastly.picsum.photos/id/1/600/600.jpg',
      'https://picsum.photos/seed/b/600/600',
    ]);
  });

  it('a logo stored with a foreign URL is left out of the PDF instead of being fetched', async () => {
    const url = 'http://127.0.0.1:9/logo.png';
    expect(await logoForPdf({ thumb: url, card: url, full: url })).toBeNull();
  });
});

describe('staff invitations', () => {
  const notified = (userId: string) => prisma.notification.count({ where: { userId, type: 'staff_invite' } });

  it('the link never reaches an account that only claims the invited address', async () => {
    const owner = await newOwner('pro', 'Invite Café');
    const params = { venueId: owner.venueId };
    const squatter = await signUp('Squatter');
    const invite = await call<{ url: string }>(inviteStaff, '/x', owner.as({ method: 'POST', params, body: { email: squatter.email, role: 'manager' } }));
    expect(invite.status).toBe(201);
    expect(await notified(squatter.userId)).toBe(0);

    // The same address, once verified (Google sign-in, for example), does get the in-app link.
    await prisma.user.update({ where: { id: squatter.userId }, data: { emailVerified: true } });
    await call(inviteStaff, '/x', owner.as({ method: 'POST', params, body: { email: squatter.email, role: 'manager' } }));
    expect(await notified(squatter.userId)).toBe(1);

    // A phone number typed into a profile is not verified: no link either.
    const phone = `+2169${String(Date.now()).slice(-7)}`;
    const claimer = await signUp('Phone Claimer');
    await prisma.user.update({ where: { id: claimer.userId }, data: { phoneNumber: phone, phoneNumberVerified: false } });
    const byPhone = await call(inviteStaff, '/x', owner.as({ method: 'POST', params, body: { phone, role: 'waiter' } }));
    expect(byPhone.status).toBe(201);
    expect(await notified(claimer.userId)).toBe(0);
  });

  it('accepting needs the token of the link and an account on the invited address', async () => {
    const owner = await newOwner('pro', 'Accept Café');
    const invitee = await signUp('Invitee');
    const stranger = await signUp('Stranger');
    const invite = await call<{ url: string }>(inviteStaff, '/x', owner.as({ method: 'POST', params: { venueId: owner.venueId }, body: { email: invitee.email, role: 'waiter' } }));
    const token = invite.body.url.split('/').pop()!;
    const accept = (who: { token: string }, value: string) =>
      call<ErrorBody>(acceptInviteRoute, '/api/v1/staff-invites/accept', bearer(who.token)({ method: 'POST', body: { token: value } }));
    expect((await accept(invitee, 'not-the-token-000000000')).status).toBe(404);
    expect((await accept(stranger, token)).status).toBe(403);
    expect(await prisma.venueStaff.count({ where: { venueId: owner.venueId } })).toBe(0);
    expect((await accept(invitee, token)).status).toBe(200);
    expect(await prisma.venueStaff.count({ where: { venueId: owner.venueId, userId: invitee.userId } })).toBe(1);
  });
});

describe('review reports', () => {
  it('reports from new or unverified accounts queue the review but do not hide it', async () => {
    const now = new Date();
    const venue = await prisma.venue.findFirstOrThrow({ where: { status: 'published' }, orderBy: { id: 'asc' }, select: { id: true, reviewCount: true } });
    const author = await signUp('Honest Author');
    const review = await prisma.review.create({ data: { venueId: venue.id, userId: author.userId, rating: 1, text: 'Service lent', status: 'visible' } });
    const report = (who: { token: string }) =>
      call<{ reported: boolean; flagged: boolean }>(reportRoute, `/api/v1/reviews/${review.id}/report`, bearer(who.token)({ method: 'POST', params: { id: review.id }, headers: at(now), body: { reason: 'Faux avis' } }));
    const status = async () => (await prisma.review.findUniqueOrThrow({ where: { id: review.id } })).status;

    const fresh = await Promise.all([signUp('R1'), signUp('R2'), signUp('R3')]);
    for (const reporter of fresh) {
      const res = await report(reporter);
      expect(res.status).toBe(201);
      expect(res.body).toEqual({ reported: true, flagged: false });
    }
    expect(await status()).toBe('visible');
    // All three are in the moderation queue.
    expect(await prisma.reviewReport.count({ where: { reviewId: review.id, resolvedAt: null } })).toBe(3);

    // Verified but created today: still not enough.
    await prisma.user.updateMany({ where: { id: { in: fresh.map((r) => r.userId) } }, data: { emailVerified: true } });
    expect((await report(fresh[0]!)).body.flagged).toBe(false);

    // Established accounts (verified, older than a week) do send it back to moderation.
    await prisma.user.updateMany({ where: { id: { in: fresh.map((r) => r.userId) } }, data: { createdAt: new Date(now.getTime() - 30 * DAY) } });
    expect((await report(fresh[0]!)).body.flagged).toBe(true);
    expect(await status()).toBe('flagged');

    // Once a moderator restored it, the same reports are not counted again.
    await prisma.reviewReport.updateMany({ where: { reviewId: review.id }, data: { resolvedAt: now } });
    await prisma.review.update({ where: { id: review.id }, data: { status: 'visible', moderationNote: null } });
    for (const reporter of fresh) expect((await report(reporter)).body.flagged).toBe(false);
    expect(await status()).toBe('visible');

    await prisma.review.delete({ where: { id: review.id } });
  });
});

describe('account deletion leaves no address behind', () => {
  it('scrubs the email and phone from the audit log and removes invitations sent to them', async () => {
    const owner = await newOwner('pro', 'Scrub Café');
    const member = await signUp('Leaving Member');
    const phone = `+2162${String(Date.now()).slice(-7)}`;
    await prisma.user.update({ where: { id: member.userId }, data: { phoneNumber: phone } });
    const params = { venueId: owner.venueId };
    const invite = await call<{ url: string }>(inviteStaff, '/x', owner.as({ method: 'POST', params, body: { email: member.email, role: 'manager' } }));
    const token = invite.body.url.split('/').pop()!;
    expect((await call(acceptInviteRoute, '/x', bearer(member.token)({ method: 'POST', body: { token } }))).status).toBe(200);
    await call(inviteStaff, '/x', owner.as({ method: 'POST', params, body: { phone, role: 'waiter' } }));
    // Something the member did in the dashboard: their email is the actor label.
    await call(patchVenue, '/x', bearer(member.token)({ method: 'PATCH', params, body: { name: 'Scrub Café 2' } }));
    const mine = { actorId: member.userId };
    expect(await prisma.auditLog.count({ where: { ...mine, actorLabel: member.email } })).toBeGreaterThan(0);

    const deleted = await call(meDelete, '/api/v1/me', bearer(member.token)({ method: 'DELETE', body: { confirm: true } }));
    expect(deleted.status).toBe(200);

    const rows = await prisma.auditLog.findMany({ where: { OR: [{ actorLabel: member.email }, { entity: 'staff_invite' }, { actorLabel: DELETED_ACTOR_LABEL }] } });
    const text = JSON.stringify(rows);
    expect(text).not.toContain(member.email);
    expect(text).not.toContain(phone);
    expect(rows.some((row) => row.actorLabel === DELETED_ACTOR_LABEL && row.action === 'venue.update')).toBe(true);
    // The owner's own rows keep their label.
    expect(await prisma.auditLog.count({ where: { actorId: owner.userId, actorLabel: owner.email } })).toBeGreaterThan(0);
    expect(await prisma.staffInvite.count({ where: { OR: [{ email: member.email }, { phone }] } })).toBe(0);
  });
});

describe('request size', () => {
  const echo = route({ auth: 'public', csrf: false, hidden: true, body: z.object({ text: z.string() }), handler: ({ body }) => ({ length: body.text.length }) });
  const post = (body: BodyInit, headers: Record<string, string> = {}) =>
    echo(new Request(`${ORIGIN}/api/v1/echo`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body, duplex: 'half' } as RequestInit), {
      params: Promise.resolve({}),
    });

  it('refuses JSON bodies above the cap, declared or streamed', async () => {
    expect((await post(JSON.stringify({ text: 'x'.repeat(1000) }))).status).toBe(200);
    const big = JSON.stringify({ text: 'x'.repeat(JSON_BODY_MAX_BYTES) });
    const declared = await post(big);
    expect(declared.status).toBe(413);
    expect(((await declared.json()) as ErrorBody).error.details).toMatchObject({ reason: 'body_too_large' });
    // No Content-Length (chunked): cut off while reading.
    const bytes = new TextEncoder().encode(big);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < bytes.length; i += 65_536) controller.enqueue(bytes.subarray(i, i + 65_536));
        controller.close();
      },
    });
    expect((await post(stream)).status).toBe(413);
  });

  it('analytics meta is a handful of short keys', async () => {
    const venue = await prisma.venue.findFirstOrThrow({ where: { status: 'published' }, select: { id: true } });
    const send = (meta: Record<string, unknown>) =>
      call(analyticsRoute, '/api/v1/analytics', { method: 'POST', body: { events: [{ venueId: venue.id, type: 'venue_view', source: 'web', meta }] } });
    expect((await send({ itemId: 'abc', placement: 'home' })).status).toBe(202);
    expect((await send(Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`k${i}`, i])))).status).toBe(422);
    expect((await send({ ['k'.repeat(41)]: 1 })).status).toBe(422);
    expect((await send({ nested: { a: 1 } })).status).toBe(422);
  });
});

describe('image optimizer sources', () => {
  it('allow this project’s Blob store only, never every store', () => {
    const env = { NODE_ENV: 'production', BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_AbC123xyz_secretsecret' };
    expect(blobStoreHost(env)).toBe('abc123xyz.public.blob.vercel-storage.com');
    expect(blobStoreHost({ BLOB_PUBLIC_URL: 'https://files.example.com/' })).toBe('files.example.com');
    expect(blobStoreHost({})).toBeNull();
    const hosts = remotePatterns(env).map((p) => p.hostname);
    expect(hosts).toContain('abc123xyz.public.blob.vercel-storage.com');
    expect(hosts.some((host) => host.includes('*'))).toBe(false);
    expect(hosts).not.toContain('localhost');
    expect(remotePatterns({ NODE_ENV: 'production' }).map((p) => p.hostname)).toEqual([
      'picsum.photos',
      'fastly.picsum.photos',
    ]);
  });
});

describe('auth brute-force limits', () => {
  it('count sign-in and OTP attempts through the shared limiter, per client IP', async () => {
    const limiter = new MemoryRateLimiter();
    const keys: string[] = [];
    setRateLimiter({
      hit: (key, limit, windowMs, now) => {
        keys.push(key);
        return limiter.hit(key, limit, windowMs, now);
      },
      reset: (key) => limiter.reset(key),
    });
    const attempt = (path: string, ip: string) =>
      authRateLimitResponse(new Request(`${ORIGIN}/api/v1/auth${path}`, { method: 'POST', headers: { 'x-forwarded-for': ip } }));

    const budget = AUTH_RATE_LIMITS['/sign-in/email']!.limit;
    for (let i = 0; i < budget; i += 1) expect(await attempt('/sign-in/email', '203.0.113.7')).toBeNull();
    const blocked = await attempt('/sign-in/email', '203.0.113.7');
    expect(blocked?.status).toBe(429);
    expect(blocked?.headers.get('retry-after')).toBeTruthy();
    // Another client, and another endpoint, have their own budget.
    expect(await attempt('/sign-in/email', '203.0.113.8')).toBeNull();
    for (let i = 0; i < AUTH_RATE_LIMITS['/phone-number/verify']!.limit; i += 1) {
      expect(await attempt('/phone-number/verify', '203.0.113.7')).toBeNull();
    }
    expect((await attempt('/phone-number/verify', '203.0.113.7'))?.status).toBe(429);
    // Endpoints that try nothing secret are not counted.
    expect(await attempt('/sign-out', '203.0.113.7')).toBeNull();
    expect(keys).toContain('auth:/sign-in/email:ip:203.0.113.7');
    expect(keys.some((key) => key.includes('sign-out'))).toBe(false);
  });
});

describe('deleting a business', () => {
  const remove = (who: { as: typeof bearer extends (t: string) => infer R ? R : never }, businessId: string, confirm: string) =>
    call<ErrorBody & { deleted?: boolean; venues?: number }>(deleteBusinessRoute, `/api/v1/biz/businesses/${businessId}`, who.as({ method: 'DELETE', params: { businessId }, body: { confirm } }));

  it('needs the owner, the typed name and no paid purchase in progress; then the account can go', async () => {
    const storage = new MemoryStorage();
    setStorage(storage);
    const now = new Date();
    const owner = await newOwner('pro', 'Closing Café');
    const other = await newOwner('pro', 'Neighbour Café');
    const cover = await uploadedImage(owner.userId, 'cover');
    const coverKeys = await storeFiles(storage, cover);
    await call(patchVenue, '/x', owner.as({ method: 'PATCH', params: { venueId: owner.venueId }, body: { coverImage: cover } }));

    // The account cannot be deleted while the business exists.
    const early = await call<ErrorBody>(meDelete, '/api/v1/me', owner.as({ method: 'DELETE', body: { confirm: true } }));
    expect(early.status).toBe(409);
    expect(early.body.error.details).toMatchObject({ reason: 'owns_business' });

    expect((await remove(other, owner.businessId, 'Test Business')).status).toBe(404);
    const wrong = await remove(owner, owner.businessId, 'Another name');
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.details).toMatchObject({ reason: 'confirmation_required' });

    const boost = await prisma.boost.create({
      data: {
        venueId: owner.venueId,
        type: 'featured_home',
        scopeKind: 'governorate',
        governorate: 'tunis',
        scopeKey: 'gov:tunis',
        startsAt: new Date(now.getTime() - DAY),
        endsAt: new Date(now.getTime() + 6 * DAY),
        durationDays: 7,
        priceMillimes: 35_000,
        status: 'active',
      },
    });
    const blocked = await remove(owner, owner.businessId, 'Test Business');
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.details).toMatchObject({ reason: 'business_has_open_purchases', boosts: 1, physicalOrders: 0 });
    expect(await prisma.business.count({ where: { id: owner.businessId } })).toBe(1);

    await prisma.boost.update({ where: { id: boost.id }, data: { status: 'ended', endsAt: now } });
    const payment = await prisma.payment.create({
      data: { provider: 'konnect', purpose: 'boost', refId: boost.id, amountMillimes: 35_000, status: 'paid', businessId: owner.businessId, userId: owner.userId },
    });
    const done = await remove(owner, owner.businessId, '  test business ');
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ deleted: true, venues: 1 });
    expect(await prisma.business.count({ where: { id: owner.businessId } })).toBe(0);
    expect(await prisma.venue.count({ where: { id: owner.venueId } })).toBe(0);
    expect(await prisma.boost.count({ where: { id: boost.id } })).toBe(0);
    // The payment stays for the books, without the business; the venue's own files are gone.
    expect(await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).toMatchObject({ businessId: null, amountMillimes: 35_000 });
    for (const key of coverKeys) expect(await storage.get(key)).toBeNull();
    expect(await prisma.business.count({ where: { id: other.businessId } })).toBe(1);

    const gone = await call(meDelete, '/api/v1/me', owner.as({ method: 'DELETE', body: { confirm: true } }));
    expect(gone.status).toBe(200);
    expect(await prisma.user.count({ where: { id: owner.userId } })).toBe(0);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).userId).toBeNull();
  });
});
