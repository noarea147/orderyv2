import { SEED_FREE_VENUE, SEED_MAIN_VENUE } from '@ordery/db/seed-constants';
import type { Action } from '@ordery/shared';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { GET as getMe } from '@/app/api/v1/me/route';
import { requireBusinessOwner, requireVenueAccess, route } from '@/server/api';
import { call, type ErrorBody, type UserKey } from './helpers';

/** A venue-scoped route the way feature routes are written: wrapper + `requireVenueAccess`. */
function venueRoute(action: Action) {
  return route({
    auth: 'user',
    params: z.object({ venueId: z.string() }),
    handler: async ({ auth, params }) => {
      const venue = await requireVenueAccess(auth, params.venueId, action);
      return { venueId: venue.id };
    },
  });
}

async function statusFor(action: Action, as: UserKey, venueId: string = SEED_MAIN_VENUE.id): Promise<number> {
  const result = await call(venueRoute(action), `/api/v1/biz/venues/${venueId}/x`, { as, params: { venueId } });
  return result.status;
}

const adminOnly = route({ auth: 'admin', handler: ({ user }) => ({ id: user.id }) });
const userOnly = route({ auth: 'user', handler: ({ user }) => ({ id: user.id }) });
const publicRoute = route({ auth: 'public', handler: ({ user }) => ({ signedIn: Boolean(user) }) });

describe('route() auth modes', () => {
  it('public routes accept guests and signed-in users', async () => {
    expect((await call<{ signedIn: boolean }>(publicRoute, '/api/v1/x')).body).toEqual({ signedIn: false });
    expect((await call<{ signedIn: boolean }>(publicRoute, '/api/v1/x', { as: 'customer' })).body).toEqual({
      signedIn: true,
    });
  });

  it('user routes reject guests with 401 UNAUTHORIZED', async () => {
    const result = await call<ErrorBody>(userOnly, '/api/v1/x');
    expect(result.status).toBe(401);
    expect(result.body.error.code).toBe('UNAUTHORIZED');
  });

  it('an invalid bearer token is a guest', async () => {
    const result = await call<ErrorBody>(userOnly, '/api/v1/x', { headers: { authorization: 'Bearer nope' } });
    expect(result.status).toBe(401);
  });

  it('admin routes: 401 for guests, 403 for every non-admin role, 200 for the admin', async () => {
    expect((await call(adminOnly, '/api/v1/admin/x')).status).toBe(401);
    for (const user of ['customer', 'owner1', 'manager', 'waiter', 'editor'] as const) {
      const result = await call<ErrorBody>(adminOnly, '/api/v1/admin/x', { as: user });
      expect(result.status, user).toBe(403);
      expect(result.body.error.code).toBe('FORBIDDEN');
    }
    expect((await call(adminOnly, '/api/v1/admin/x', { as: 'admin' })).status).toBe(200);
  });
});

describe('requireVenueAccess per role (seeded main venue)', () => {
  it('owner can do everything on their venue, including billing-level actions', async () => {
    for (const action of ['menu:write', 'order:board', 'venue:settings', 'venue:delete', 'boost:purchase'] as const) {
      expect(await statusFor(action, 'owner1'), action).toBe(200);
    }
  });

  it('admin can act on any venue', async () => {
    expect(await statusFor('menu:write', 'admin')).toBe(200);
    expect(await statusFor('venue:delete', 'admin', SEED_FREE_VENUE.id)).toBe(200);
  });

  it('manager: everything except billing and deleting the venue', async () => {
    expect(await statusFor('menu:write', 'manager')).toBe(200);
    expect(await statusFor('order:board', 'manager')).toBe(200);
    expect(await statusFor('venue:settings', 'manager')).toBe(200);
    expect(await statusFor('venue:delete', 'manager')).toBe(403);
    expect(await statusFor('subscription:manage', 'manager')).toBe(403);
  });

  it('waiter: order board and availability, not the menu editor', async () => {
    expect(await statusFor('order:board', 'waiter')).toBe(200);
    expect(await statusFor('order:update_status', 'waiter')).toBe(200);
    expect(await statusFor('menu:availability', 'waiter')).toBe(200);
    expect(await statusFor('menu:write', 'waiter')).toBe(403);
    expect(await statusFor('event:write', 'waiter')).toBe(403);
  });

  it('editor: menu and events only', async () => {
    expect(await statusFor('menu:write', 'editor')).toBe(200);
    expect(await statusFor('event:write', 'editor')).toBe(200);
    expect(await statusFor('order:board', 'editor')).toBe(403);
    expect(await statusFor('venue:settings', 'editor')).toBe(403);
  });

  it('people unrelated to the venue get 404 (its existence is not revealed)', async () => {
    for (const user of ['customer', 'owner2', 'owner3'] as const) {
      expect(await statusFor('menu:write', user), user).toBe(404);
    }
    // Staff of the main venue have no access to another business's venue.
    expect(await statusFor('menu:write', 'manager', SEED_FREE_VENUE.id)).toBe(404);
    expect(await statusFor('menu:write', 'owner1', 'does_not_exist')).toBe(404);
  });

  it('requireBusinessOwner: only the owner (or an admin)', async () => {
    const ownerRoute = route({
      auth: 'user',
      handler: async ({ auth }) => {
        const business = await requireBusinessOwner(auth, 'seed_business_1');
        return { id: business.id };
      },
    });
    expect((await call(ownerRoute, '/api/v1/x', { as: 'owner1' })).status).toBe(200);
    expect((await call(ownerRoute, '/api/v1/x', { as: 'admin' })).status).toBe(200);
    for (const user of ['manager', 'owner2', 'customer'] as const) {
      expect([403, 404], user).toContain((await call(ownerRoute, '/api/v1/x', { as: user })).status);
    }
  });
});

describe('GET /api/v1/me', () => {
  interface Me {
    email: string;
    role: string;
    businesses: { id: string }[];
    venues: { id: string; role: string }[];
  }

  it('401 for guests', async () => {
    expect((await call(getMe, '/api/v1/me')).status).toBe(401);
  });

  it('returns the seeded admin', async () => {
    const result = await call<Me>(getMe, '/api/v1/me', { as: 'admin' });
    expect(result.status).toBe(200);
    expect(result.body.email).toBe('admin@ordery.local');
    expect(result.body.role).toBe('admin');
  });

  it('returns memberships: businesses for owners, venue roles for staff', async () => {
    const owner = await call<Me>(getMe, '/api/v1/me', { as: 'owner1' });
    expect(owner.body.businesses.map((b) => b.id)).toContain('seed_business_1');
    expect(owner.body.venues.find((v) => v.id === SEED_MAIN_VENUE.id)?.role).toBe('owner');

    const waiter = await call<Me>(getMe, '/api/v1/me', { as: 'waiter' });
    expect(waiter.body.businesses).toEqual([]);
    expect(waiter.body.venues.find((v) => v.id === SEED_MAIN_VENUE.id)?.role).toBe('waiter');
  });
});
