import { prisma } from '@ordery/db';
import { SEED_FREE_VENUE, SEED_MAIN_VENUE } from '@ordery/db/seed-constants';
import { describe, expect, it } from 'vitest';
import { POST as createBusiness } from '@/app/api/v1/biz/businesses/route';
import { GET as checklistRoute } from '@/app/api/v1/biz/venues/[venueId]/checklist/route';
import { PUT as putHours } from '@/app/api/v1/biz/venues/[venueId]/hours/route';
import { POST as createPhoto } from '@/app/api/v1/biz/venues/[venueId]/photos/route';
import { POST as reorderPhotos } from '@/app/api/v1/biz/venues/[venueId]/photos/reorder/route';
import { POST as publish } from '@/app/api/v1/biz/venues/[venueId]/publish/route';
import {
  DELETE as deleteVenue,
  GET as getVenue,
  PATCH as patchVenue,
} from '@/app/api/v1/biz/venues/[venueId]/route';
import { PATCH as patchSettings } from '@/app/api/v1/biz/venues/[venueId]/settings/route';
import { POST as unpublish } from '@/app/api/v1/biz/venues/[venueId]/unpublish/route';
import { GET as listVenues, POST as createVenue } from '@/app/api/v1/biz/venues/route';
import { POST as createItem } from '@/app/api/v1/biz/items/route';
import { generateVenueSlug, slugBase, transliterateArabic } from '@/server/biz/venues';
import { VENUE_INPUT, newOwner, signUp, bearer } from './biz-helpers';
import { call, uploadedImage, type ErrorBody } from './helpers';

const IMAGE = {
  thumb: 'https://picsum.photos/seed/t/200',
  card: 'https://picsum.photos/seed/t/600',
  full: 'https://picsum.photos/seed/t/1400',
};

describe('slugs', () => {
  it('transliterates Arabic names and strips accents', () => {
    expect(transliterateArabic('مقهى')).toBe('mkha');
    expect(slugBase('مقهى الياسمين')).toMatch(/^[a-z0-9-]+$/);
    expect(slugBase('Café des Délices')).toBe('cafe-des-delices');
    expect(slugBase('★★★')).toBe('venue');
  });

  it('adds the neighborhood, then a number, when the slug is taken', async () => {
    expect(await generateVenueSlug('Café Jasmin du Lac', 'Lac 1')).toBe('cafe-jasmin-du-lac-lac-1');
    expect(await generateVenueSlug('Brand New Place', 'Lac 1')).toBe('brand-new-place');
  });
});

describe('onboarding: business + venue', () => {
  it('a new user creates their business once (free plan), then venues within the plan limit', async () => {
    const user = await signUp();
    const as = bearer(user.token);
    const body = {
      legalName: 'Le Petit Coin SARL',
      displayName: 'Le Petit Coin',
      phone: '+216 22 333 444',
      email: user.email,
    };
    const first = await call<{ id: string; plan: { code: string } }>(
      createBusiness,
      '/api/v1/biz/businesses',
      as({ method: 'POST', body }),
    );
    expect(first.status).toBe(201);
    expect(first.body.plan.code).toBe('free');
    const again = await call<ErrorBody>(
      createBusiness,
      '/api/v1/biz/businesses',
      as({ method: 'POST', body }),
    );
    expect(again.status).toBe(409);

    const venue = await call<{
      id: string;
      slug: string;
      status: string;
      qrToken: string;
      role: string;
    }>(
      createVenue,
      '/api/v1/biz/venues',
      as({ method: 'POST', body: { ...VENUE_INPUT, name: 'Le Petit Coin' } }),
    );
    expect(venue.status).toBe(201);
    expect(venue.body.status).toBe('draft');
    expect(venue.body.slug).toMatch(/^le-petit-coin/);
    expect(venue.body.qrToken).toHaveLength(22);
    expect(await prisma.menu.count({ where: { venueId: venue.body.id, isDefault: true } })).toBe(1);
    const row = await prisma.venue.findUniqueOrThrow({ where: { id: venue.body.id } });
    expect(row.searchText).toContain('petit coin');

    const second = await call<ErrorBody>(
      createVenue,
      '/api/v1/biz/venues',
      as({ method: 'POST', body: VENUE_INPUT }),
    );
    expect(second.status).toBe(402);
    expect(second.body.error.code).toBe('PLAN_LIMIT');

    const list = await call<{ items: { id: string; role: string }[] }>(
      listVenues,
      '/api/v1/biz/venues',
      as(),
    );
    expect(list.body.items).toEqual([
      expect.objectContaining({ id: venue.body.id, role: 'owner' }),
    ]);
  });

  it('a user without a business cannot create a venue', async () => {
    const user = await signUp();
    const result = await call<ErrorBody>(
      createVenue,
      '/api/v1/biz/venues',
      bearer(user.token)({ method: 'POST', body: VENUE_INPUT }),
    );
    expect(result.status).toBe(400);
    expect(result.body.error.details?.reason).toBe('no_business');
  });
});

describe('publish checklist', () => {
  it('refuses to publish until the required items are done, then publishes', async () => {
    const owner = await newOwner('premium', 'Checklist Café');
    const params = { venueId: owner.venueId };
    const path = `/api/v1/biz/venues/${owner.venueId}`;
    const checklist = await call<{ ready: boolean; missing: string[] }>(
      checklistRoute,
      `${path}/checklist`,
      owner.as({ params }),
    );
    expect(checklist.body.ready).toBe(false);
    expect(checklist.body.missing).toEqual(expect.arrayContaining(['hours', 'menu', 'cover']));

    const refused = await call<ErrorBody>(
      publish,
      `${path}/publish`,
      owner.as({ method: 'POST', params }),
    );
    expect(refused.status).toBe(409);
    expect(refused.body.error.details?.missing).toEqual(
      expect.arrayContaining(['hours', 'menu', 'cover']),
    );

    const ranges = [1, 2, 3, 4, 5].map((weekday) => ({
      weekday,
      opens: '07:00',
      closes: '01:00',
      closesNextDay: true,
    }));
    expect(
      (await call(putHours, `${path}/hours`, owner.as({ method: 'PUT', params, body: { ranges } })))
        .status,
    ).toBe(200);
    expect(
      (
        await call(
          patchVenue,
          path,
          owner.as({
            method: 'PATCH',
            params,
            body: { coverImage: await uploadedImage(owner.userId, 'cover'), logo: await uploadedImage(owner.userId, 'logo') },
          }),
        )
      ).status,
    ).toBe(200);
    const section = await prisma.menuSection.create({
      data: {
        menuId: (await prisma.menu.findFirstOrThrow({ where: { venueId: owner.venueId } })).id,
        name: { fr: 'Cafés' },
      },
    });
    const item = await call(
      createItem,
      '/api/v1/biz/items',
      owner.as({
        method: 'POST',
        body: {
          sectionId: section.id,
          name: { fr: 'Express', ar: 'اكسبريس' },
          priceMillimes: 1800,
        },
      }),
    );
    expect(item.status).toBe(201);

    const ok = await call<{ status: string; publishedAt: string }>(
      publish,
      `${path}/publish`,
      owner.as({ method: 'POST', params }),
    );
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe('published');
    expect(ok.body.publishedAt).toBeTruthy();
    const venue = await prisma.venue.findUniqueOrThrow({ where: { id: owner.venueId } });
    expect(venue.priceLevel).toBe(1);
    expect(venue.menuUpdatedAt).not.toBeNull();

    const back = await call<{ status: string }>(
      unpublish,
      `${path}/unpublish`,
      owner.as({ method: 'POST', params }),
    );
    expect(back.body.status).toBe('draft');
  });
});

describe('venue RBAC', () => {
  const params = { venueId: SEED_MAIN_VENUE.id };
  const path = `/api/v1/biz/venues/${SEED_MAIN_VENUE.id}`;

  it('every team member can read the venue; unrelated users get 404', async () => {
    for (const as of ['owner1', 'manager', 'waiter', 'editor', 'admin'] as const) {
      expect((await call(getVenue, path, { as, params })).status, as).toBe(200);
    }
    for (const as of ['owner2', 'customer'] as const) {
      expect((await call(getVenue, path, { as, params })).status, as).toBe(404);
    }
  });

  it('profile edits: owner and manager only', async () => {
    // Same values as the seed: other test files rely on the demo venue.
    const current = await prisma.venue.findUniqueOrThrow({ where: { id: SEED_MAIN_VENUE.id } });
    const body = { instagram: current.instagram };
    expect(
      (await call(patchVenue, path, { as: 'manager', method: 'PATCH', params, body })).status,
    ).toBe(200);
    expect(
      (await call(patchVenue, path, { as: 'waiter', method: 'PATCH', params, body })).status,
    ).toBe(403);
    expect(
      (await call(patchVenue, path, { as: 'editor', method: 'PATCH', params, body })).status,
    ).toBe(403);
  });

  it('settings: manager yes, editor and waiter no; ordering needs a plan with ordering', async () => {
    const current = await prisma.venue.findUniqueOrThrow({ where: { id: SEED_MAIN_VENUE.id } });
    const body = { minOrderMillimes: current.minOrderMillimes };
    expect(
      (
        await call(patchSettings, `${path}/settings`, {
          as: 'manager',
          method: 'PATCH',
          params,
          body,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await call(patchSettings, `${path}/settings`, {
          as: 'editor',
          method: 'PATCH',
          params,
          body,
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await call(patchSettings, `${path}/settings`, {
          as: 'waiter',
          method: 'PATCH',
          params,
          body,
        })
      ).status,
    ).toBe(403);
    const free = await call<ErrorBody>(
      patchSettings,
      `/api/v1/biz/venues/${SEED_FREE_VENUE.id}/settings`,
      {
        as: 'owner3',
        method: 'PATCH',
        params: { venueId: SEED_FREE_VENUE.id },
        body: { acceptOrders: true },
      },
    );
    expect(free.status).toBe(402);
    expect(free.body.error.code).toBe('PLAN_FEATURE');
  });

  it('deleting: owner only, with the slug as confirmation', async () => {
    const owner = await newOwner('premium', 'To Delete');
    const venue = await prisma.venue.findUniqueOrThrow({ where: { id: owner.venueId } });
    const p = { venueId: venue.id };
    expect(
      (
        await call(
          deleteVenue,
          `/api/v1/biz/venues/${venue.id}`,
          owner.as({ method: 'DELETE', params: p }),
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await call(
          deleteVenue,
          `/api/v1/biz/venues/${venue.id}?confirm=${venue.slug}`,
          owner.as({ method: 'DELETE', params: p }),
        )
      ).status,
    ).toBe(204);
    expect(await prisma.venue.findUnique({ where: { id: venue.id } })).toBeNull();
    expect(
      (
        await call(deleteVenue, `${path}?confirm=${SEED_MAIN_VENUE.slug}`, {
          as: 'manager',
          method: 'DELETE',
          params,
        })
      ).status,
    ).toBe(403);
  });
});

describe('photos', () => {
  it('adds and reorders photos; waiters cannot', async () => {
    const owner = await newOwner('premium', 'Photo Café');
    const params = { venueId: owner.venueId };
    const path = `/api/v1/biz/venues/${owner.venueId}/photos`;
    const a = await call<{ id: string; order: number }>(
      createPhoto,
      path,
      owner.as({ method: 'POST', params, body: { image: await uploadedImage(owner.userId), caption: 'Terrasse' } }),
    );
    const b = await call<{ id: string; order: number }>(
      createPhoto,
      path,
      owner.as({ method: 'POST', params, body: { image: await uploadedImage(owner.userId) } }),
    );
    expect([a.body.order, b.body.order]).toEqual([0, 1]);
    expect(
      (
        await call(
          reorderPhotos,
          `${path}/reorder`,
          owner.as({ method: 'POST', params, body: { ids: [b.body.id, a.body.id] } }),
        )
      ).status,
    ).toBe(200);
    const rows = await prisma.photo.findMany({
      where: { venueId: owner.venueId },
      orderBy: { order: 'asc' },
    });
    expect(rows.map((r) => r.id)).toEqual([b.body.id, a.body.id]);
    const waiter = await call(createPhoto, `/api/v1/biz/venues/${SEED_MAIN_VENUE.id}/photos`, {
      as: 'waiter',
      method: 'POST',
      params: { venueId: SEED_MAIN_VENUE.id },
      body: { image: IMAGE },
    });
    expect(waiter.status).toBe(403);
  });
});
