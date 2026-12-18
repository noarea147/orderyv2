import { prisma } from '@ordery/db';
import { SEED_FREE_VENUE, SEED_MAIN_VENUE } from '@ordery/db/seed-constants';
import { isQrToken } from '@ordery/shared';
import { describe, expect, it } from 'vitest';
import { GET as cronDaily } from '@/app/api/cron/daily/route';
import { PATCH as patchEvent } from '@/app/api/v1/biz/events/[eventId]/route';
import { PUT as putReply } from '@/app/api/v1/biz/reviews/[reviewId]/reply/route';
import { POST as reportReview } from '@/app/api/v1/biz/reviews/[reviewId]/report/route';
import { DELETE as removeStaff, PATCH as patchStaff } from '@/app/api/v1/biz/staff/[staffId]/route';
import { GET as tableQrSvg } from '@/app/api/v1/biz/tables/[tableId]/qr.svg/route';
import { POST as regenerateToken } from '@/app/api/v1/biz/tables/[tableId]/regenerate-token/route';
import { GET as calendar } from '@/app/api/v1/biz/venues/[venueId]/calendar/route';
import { POST as createEvent } from '@/app/api/v1/biz/venues/[venueId]/events/route';
import { PUT as putHours } from '@/app/api/v1/biz/venues/[venueId]/hours/route';
import { PUT as putRamadan } from '@/app/api/v1/biz/venues/[venueId]/ramadan/route';
import { GET as listReviews } from '@/app/api/v1/biz/venues/[venueId]/reviews/route';
import { GET as reviewSummary } from '@/app/api/v1/biz/venues/[venueId]/reviews/summary/route';
import { POST as createSpecial } from '@/app/api/v1/biz/venues/[venueId]/special-hours/route';
import {
  GET as listStaff,
  POST as inviteStaff,
} from '@/app/api/v1/biz/venues/[venueId]/staff/route';
import { POST as bulkTables } from '@/app/api/v1/biz/venues/[venueId]/tables/bulk/route';
import { GET as qrPdf } from '@/app/api/v1/biz/venues/[venueId]/tables/qr.pdf/route';
import {
  GET as listTables,
  POST as createTable,
} from '@/app/api/v1/biz/venues/[venueId]/tables/route';
import { archivePastEvents } from '@/server/biz/events';
import { clearMailbox, latestEmailTo } from '@/server/email';
import { newOwner, signUp } from './biz-helpers';
import { call, ORIGIN, type ErrorBody } from './helpers';

/** Reference time of the seeded data (test/global-setup.ts): jobs run at that time so seeded events stay as seeded. */
const SEED_NOW = new Date('2026-11-18T09:30:00.000Z');

describe('tables and QR codes', () => {
  it('bulk-creates T1–T5 in a zone with random 22-char tokens, skipping existing labels', async () => {
    const owner = await newOwner('free', 'QR Café');
    const params = { venueId: owner.venueId };
    expect(
      (
        await call(
          createTable,
          '/x',
          owner.as({ method: 'POST', params, body: { label: 'T2', zone: 'Salle' } }),
        )
      ).status,
    ).toBe(201);
    const bulk = await call<{
      created: { label: string; zone: string; qrToken: string; qrUrl: string }[];
      skipped: string[];
    }>(
      bulkTables,
      '/x',
      owner.as({ method: 'POST', params, body: { prefix: 'T', from: 1, to: 5, zone: 'Terrasse' } }),
    );
    expect(bulk.status).toBe(201);
    expect(bulk.body.created.map((t) => t.label)).toEqual(['T1', 'T3', 'T4', 'T5']);
    expect(bulk.body.skipped).toEqual(['T2']);
    expect(bulk.body.created.every((t) => t.zone === 'Terrasse' && isQrToken(t.qrToken))).toBe(
      true,
    );
    expect(new Set(bulk.body.created.map((t) => t.qrToken)).size).toBe(4);
    expect(bulk.body.created[0]!.qrUrl).toBe(
      `http://localhost:3000/q/${bulk.body.created[0]!.qrToken}`,
    );
    const list = await call<{ items: { label: string }[] }>(listTables, '/x', owner.as({ params }));
    expect(list.body.items.map((t) => t.label)).toEqual(['T2', 'T1', 'T3', 'T4', 'T5']);
    const dup = await call<ErrorBody>(
      createTable,
      '/x',
      owner.as({ method: 'POST', params, body: { label: 'T1' } }),
    );
    expect(dup.status).toBe(409);
  });

  it('serves a table QR as SVG, regenerates tokens and renders the A4 PDF sheet', async () => {
    const table = await prisma.table.findFirstOrThrow({ where: { venueId: SEED_MAIN_VENUE.id } });
    const svg = await tableQrSvg(
      new Request(`${ORIGIN}/x`, {
        headers: {
          authorization: `Bearer ${await import('./helpers').then((h) => h.tokenFor('waiter'))}`,
        },
      }),
      {
        params: Promise.resolve({ tableId: table.id }),
      },
    );
    expect(svg.status).toBe(200);
    expect(svg.headers.get('content-type')).toContain('image/svg+xml');
    expect(await svg.text()).toContain('<svg');

    const owner = await newOwner('free', 'Token Café');
    const created = await call<{ id: string; qrToken: string }>(
      createTable,
      '/x',
      owner.as({ method: 'POST', params: { venueId: owner.venueId }, body: { label: 'A1' } }),
    );
    const regenerated = await call<{ qrToken: string }>(
      regenerateToken,
      '/x',
      owner.as({ method: 'POST', params: { tableId: created.body.id } }),
    );
    expect(regenerated.body.qrToken).not.toBe(created.body.qrToken);
    expect(regenerated.body.qrToken).toHaveLength(22);

    const pdf = await qrPdf(
      new Request(`${ORIGIN}/x?venueQr=1`, { headers: { authorization: `Bearer ${owner.token}` } }),
      {
        params: Promise.resolve({ venueId: owner.venueId }),
      },
    );
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get('content-type')).toBe('application/pdf');
    expect(
      Buffer.from(await pdf.arrayBuffer())
        .subarray(0, 4)
        .toString(),
    ).toBe('%PDF');
  }, 60_000);

  it('waiters can list tables but not create them', async () => {
    const params = { venueId: SEED_MAIN_VENUE.id };
    expect((await call(listTables, '/x', { as: 'waiter', params })).status).toBe(200);
    expect(
      (
        await call(createTable, '/x', {
          as: 'waiter',
          method: 'POST',
          params,
          body: { label: 'X99' },
        })
      ).status,
    ).toBe(403);
    expect((await call(listTables, '/x', { as: 'editor', params })).status).toBe(403);
  });
});

describe('hours and calendar', () => {
  it('rejects overlapping ranges, accepts after-midnight closing, special days and Ramadan hours', async () => {
    const owner = await newOwner('premium', 'Hours Café');
    const params = { venueId: owner.venueId };
    const overlap = await call<ErrorBody>(
      putHours,
      '/x',
      owner.as({
        method: 'PUT',
        params,
        body: {
          ranges: [
            { weekday: 1, opens: '08:00', closes: '14:00' },
            { weekday: 1, opens: '12:00', closes: '18:00' },
          ],
        },
      }),
    );
    expect(overlap.status).toBe(422);
    expect(overlap.body.error.details?.weekdays).toEqual([1]);
    const ok = await call<{ weekly: unknown[] }>(
      putHours,
      '/x',
      owner.as({
        method: 'PUT',
        params,
        body: {
          ranges: [
            { weekday: 5, opens: '18:00', closes: '02:00', closesNextDay: true },
            { weekday: 6, opens: '08:00', closes: '12:00' },
            { weekday: 6, opens: '14:00', closes: '23:00' },
          ],
        },
      }),
    );
    expect(ok.status).toBe(200);
    expect(ok.body.weekly).toHaveLength(3);

    const special = await call<{ date: string; closed: boolean }>(
      createSpecial,
      '/x',
      owner.as({
        method: 'POST',
        params,
        body: { date: '2030-01-01', closed: true, note: 'Nouvel an' },
      }),
    );
    expect(special.status).toBe(201);
    const late = await call<{ closesNextDay: boolean }>(
      createSpecial,
      '/x',
      owner.as({
        method: 'POST',
        params,
        body: { date: '2030-01-01', closed: false, opens: '20:00', closes: '03:00' },
      }),
    );
    expect(late.body.closesNextDay).toBe(true);
    expect(await prisma.specialHours.count({ where: { venueId: owner.venueId } })).toBe(1);

    const ramadan = await call<{ closesNextDay: boolean }>(
      putRamadan,
      '/x',
      owner.as({ method: 'PUT', params, body: { year: 2030, opens: '20:00', closes: '02:00' } }),
    );
    expect(ramadan.status).toBe(200);
    expect(ramadan.body.closesNextDay).toBe(true);

    // Weekly event every Friday: 4 or 5 occurrences in January 2030.
    await call(
      createEvent,
      '/x',
      owner.as({
        method: 'POST',
        params,
        body: {
          title: 'Soirée foot',
          category: 'football_match',
          startsAt: '2029-12-07T19:00:00Z',
          endsAt: '2029-12-07T21:00:00Z',
          rrule: 'FREQ=WEEKLY;BYDAY=FR',
        },
      }),
    );
    const feed = await call<{ specialHours: { date: string }[]; events: { startsAt: string }[] }>(
      calendar,
      '/x?from=2030-01-01&to=2030-01-31',
      owner.as({ params }),
    );
    expect(feed.status).toBe(200);
    expect(feed.body.specialHours.map((s) => s.date)).toEqual(['2030-01-01']);
    expect(feed.body.events).toHaveLength(4);
    const tooLong = await call(calendar, '/x?from=2030-01-01&to=2030-12-31', owner.as({ params }));
    expect(tooLong.status).toBe(422);
  });

  it('editors cannot change hours', async () => {
    const params = { venueId: SEED_MAIN_VENUE.id };
    expect(
      (await call(putHours, '/x', { as: 'editor', method: 'PUT', params, body: { ranges: [] } }))
        .status,
    ).toBe(403);
  });
});

describe('events', () => {
  it('free plan has no events', async () => {
    const result = await call<ErrorBody>(createEvent, '/x', {
      as: 'owner3',
      method: 'POST',
      params: { venueId: SEED_FREE_VENUE.id },
      body: {
        title: 'Quiz',
        category: 'quiz',
        startsAt: '2030-01-01T19:00:00Z',
        endsAt: '2030-01-01T21:00:00Z',
      },
    });
    expect(result.status).toBe(402);
    expect(result.body.error.code).toBe('PLAN_FEATURE');
  });

  it('publishing notifies followers once (push), even when published again', async () => {
    const owner = await newOwner('premium', 'Event Café');
    await prisma.venue.update({ where: { id: owner.venueId }, data: { status: 'published' } });
    const follower = await signUp('Follower');
    await prisma.follow.create({ data: { userId: follower.userId, venueId: owner.venueId } });
    const params = { venueId: owner.venueId };
    const draft = await call<{ id: string; status: string }>(
      createEvent,
      '/x',
      owner.as({
        method: 'POST',
        params,
        body: {
          title: 'Live music',
          category: 'live_music',
          startsAt: '2030-02-01T19:00:00Z',
          endsAt: '2030-02-01T22:00:00Z',
          priceMillimes: 15000,
        },
      }),
    );
    expect(draft.status).toBe(201);
    expect(await prisma.notification.count({ where: { userId: follower.userId } })).toBe(0);
    const published = await call<{ status: string; notifiedAt: string }>(
      patchEvent,
      '/x',
      owner.as({
        method: 'PATCH',
        params: { eventId: draft.body.id },
        body: { status: 'published' },
      }),
    );
    expect(published.body.status).toBe('published');
    expect(published.body.notifiedAt).toBeTruthy();
    await call(
      patchEvent,
      '/x',
      owner.as({ method: 'PATCH', params: { eventId: draft.body.id }, body: { status: 'draft' } }),
    );
    await call(
      patchEvent,
      '/x',
      owner.as({
        method: 'PATCH',
        params: { eventId: draft.body.id },
        body: { status: 'published' },
      }),
    );
    const notes = await prisma.notification.findMany({ where: { userId: follower.userId } });
    expect(notes).toHaveLength(1);
    expect(notes[0]!.type).toBe('event_new');
  });

  it('the daily job archives events that are over, not recurring ones still running', async () => {
    const owner = await newOwner('premium', 'Archive Café');
    const past = await prisma.event.create({
      data: {
        venueId: owner.venueId,
        title: 'Old',
        category: 'quiz',
        status: 'published',
        startsAt: new Date('2020-01-01T19:00:00Z'),
        endsAt: new Date('2020-01-01T21:00:00Z'),
      },
    });
    const weekly = await prisma.event.create({
      data: {
        venueId: owner.venueId,
        title: 'Weekly',
        category: 'dj',
        status: 'published',
        startsAt: new Date('2020-01-03T19:00:00Z'),
        endsAt: new Date('2020-01-03T23:00:00Z'),
        rrule: 'FREQ=WEEKLY',
      },
    });
    const archived = await archivePastEvents(SEED_NOW);
    expect(archived).toBeGreaterThanOrEqual(1);
    expect((await prisma.event.findUniqueOrThrow({ where: { id: past.id } })).status).toBe(
      'archived',
    );
    expect((await prisma.event.findUniqueOrThrow({ where: { id: weekly.id } })).status).toBe(
      'published',
    );
    expect(await archivePastEvents(SEED_NOW)).toBe(0);
  });
});

describe('reviews (owner side)', () => {
  it('lists with filters, summarizes with a 12-month trend; staff without the right get 403', async () => {
    const params = { venueId: SEED_MAIN_VENUE.id };
    const all = await call<{ items: { reply: unknown }[] }>(listReviews, '/x?limit=50', {
      as: 'manager',
      params,
    });
    expect(all.status).toBe(200);
    const unreplied = await call<{ items: { reply: unknown }[] }>(
      listReviews,
      '/x?replied=false&limit=50',
      { as: 'manager', params },
    );
    expect(unreplied.body.items.every((r) => r.reply === null)).toBe(true);
    const summary = await call<{ reviewCount: number; distribution: number[]; trend: unknown[] }>(
      reviewSummary,
      '/x',
      { as: 'owner1', params },
    );
    expect(summary.body.trend).toHaveLength(12);
    expect(summary.body.distribution.reduce((a, b) => a + b, 0)).toBe(summary.body.reviewCount);
    expect((await call(listReviews, '/x', { as: 'waiter', params })).status).toBe(403);
    expect((await call(listReviews, '/x', { as: 'editor', params })).status).toBe(403);
  });

  it('replying notifies the reviewer once; editing does not; profanity is refused; reports go to admins', async () => {
    const owner = await newOwner('premium', 'Review Café');
    const reviewer = await signUp('Reviewer');
    const review = await prisma.review.create({
      data: {
        venueId: owner.venueId,
        userId: reviewer.userId,
        rating: 4,
        text: 'Très bon capucin',
      },
    });
    const params = { reviewId: review.id };
    const reply = await call<{ reply: { text: string } }>(
      putReply,
      '/x',
      owner.as({ method: 'PUT', params, body: { text: 'Merci beaucoup !' } }),
    );
    expect(reply.status).toBe(200);
    expect(reply.body.reply.text).toBe('Merci beaucoup !');
    await call(
      putReply,
      '/x',
      owner.as({ method: 'PUT', params, body: { text: 'Merci, à bientôt !' } }),
    );
    expect(await prisma.reviewReply.count({ where: { reviewId: review.id } })).toBe(1);
    expect(
      await prisma.notification.count({ where: { userId: reviewer.userId, type: 'review_reply' } }),
    ).toBe(1);
    const rude = await call<ErrorBody>(
      putReply,
      '/x',
      owner.as({ method: 'PUT', params, body: { text: 'merde' } }),
    );
    expect(rude.status).toBe(422);
    expect(rude.body.error.code).toBe('PROFANITY');

    const report = await call(
      reportReview,
      '/x',
      owner.as({ method: 'POST', params, body: { reason: 'Pas un client' } }),
    );
    expect(report.status).toBe(201);
    expect(
      (
        await call(
          reportReview,
          '/x',
          owner.as({ method: 'POST', params, body: { reason: 'Encore' } }),
        )
      ).status,
    ).toBe(409);
    expect(await prisma.reviewReport.count({ where: { reviewId: review.id, byVenue: true } })).toBe(
      1,
    );
  });
});

describe('staff', () => {
  it('invites by email (mail + link), counts seats, changes roles and removes members', async () => {
    const owner = await newOwner('pro', 'Team Café');
    const params = { venueId: owner.venueId };
    clearMailbox();
    const invite = await call<{ url: string; role: string; state: string; emailed: boolean }>(
      inviteStaff,
      '/x',
      owner.as({
        method: 'POST',
        params,
        body: { email: 'new.waiter@test.ordery.local', role: 'waiter' },
      }),
    );
    expect(invite.status).toBe(201);
    expect(invite.body).toMatchObject({ role: 'waiter', state: 'pending', emailed: true });
    const mail = latestEmailTo('new.waiter@test.ordery.local');
    expect(mail?.html).toContain(invite.body.url);

    const byPhone = await call<{ url: string; emailed: boolean }>(
      inviteStaff,
      '/x',
      owner.as({ method: 'POST', params, body: { phone: '+216 55 123 456', role: 'editor' } }),
    );
    expect(byPhone.status).toBe(201);
    expect(byPhone.body.emailed).toBe(false);

    const team = await call<{ invites: unknown[]; seats: { used: number; limit: number | null } }>(
      listStaff,
      '/x',
      owner.as({ params }),
    );
    expect(team.body.invites).toHaveLength(2);
    expect(team.body.seats.used).toBe(2);

    const member = await signUp('Member');
    const staff = await prisma.venueStaff.create({
      data: { venueId: owner.venueId, userId: member.userId, role: 'waiter' },
    });
    const role = await call<{ role: string }>(
      patchStaff,
      '/x',
      owner.as({ method: 'PATCH', params: { staffId: staff.id }, body: { role: 'manager' } }),
    );
    expect(role.body.role).toBe('manager');
    expect(
      (await call(removeStaff, '/x', owner.as({ method: 'DELETE', params: { staffId: staff.id } })))
        .status,
    ).toBe(204);
  });

  it('free plan cannot invite; waiters cannot manage the team', async () => {
    const free = await call<ErrorBody>(inviteStaff, '/x', {
      as: 'owner3',
      method: 'POST',
      params: { venueId: SEED_FREE_VENUE.id },
      body: { email: 'x@test.ordery.local', role: 'waiter' },
    });
    expect(free.status).toBe(402);
    const params = { venueId: SEED_MAIN_VENUE.id };
    expect((await call(listStaff, '/x', { as: 'waiter', params })).status).toBe(403);
    expect(
      (
        await call(inviteStaff, '/x', {
          as: 'editor',
          method: 'POST',
          params,
          body: { email: 'y@test.ordery.local', role: 'waiter' },
        })
      ).status,
    ).toBe(403);
  });
});

describe('cron', () => {
  it('requires CRON_SECRET when it is set', async () => {
    process.env.CRON_SECRET = 'cron-test-secret';
    try {
      expect(
        (await cronDaily(new Request(`${ORIGIN}/api/cron/daily`), { params: Promise.resolve({}) }))
          .status,
      ).toBe(401);
      const ok = await cronDaily(
        new Request(`${ORIGIN}/api/cron/daily`, {
          headers: {
            authorization: 'Bearer cron-test-secret',
            'x-ordery-now': SEED_NOW.toISOString(),
          },
        }),
        {
          params: Promise.resolve({}),
        },
      );
      expect(ok.status).toBe(200);
      const body = (await ok.json()) as { availability: unknown; eventsArchived: number };
      expect(body).toHaveProperty('availability');
      expect(typeof body.eventsArchived).toBe('number');
    } finally {
      delete process.env.CRON_SECRET;
    }
  });
});
