import { describe, expect, it } from 'vitest';
import {
  ALL_ACTIONS,
  allowedActions,
  assertCan,
  can,
  ForbiddenError,
  GUEST,
  hasDashboardAccess,
  scopedRole,
  type Action,
  type Actor,
} from '../src';

const venue = { businessId: 'biz1', venueId: 'v1' };
const otherVenue = { businessId: 'biz2', venueId: 'v9' };

const customer: Actor = { id: 'u-customer', role: 'customer' };
const owner: Actor = { id: 'u-owner', role: 'customer', ownedBusinessIds: ['biz1'] };
const manager: Actor = {
  id: 'u-manager',
  role: 'customer',
  staff: [{ venueId: 'v1', role: 'manager' }],
};
const waiter: Actor = {
  id: 'u-waiter',
  role: 'customer',
  staff: [{ venueId: 'v1', role: 'waiter' }],
};
const editor: Actor = {
  id: 'u-editor',
  role: 'customer',
  staff: [{ venueId: 'v1', role: 'editor' }],
};
const admin: Actor = { id: 'u-admin', role: 'admin' };
const banned: Actor = {
  id: 'u-banned',
  role: 'customer',
  banned: true,
  ownedBusinessIds: ['biz1'],
};

function expectAll(
  actor: Actor | null,
  actions: Action[],
  expected: boolean,
  resource = venue,
): void {
  for (const action of actions) {
    expect(can(actor, action, resource), `${actor?.id ?? 'guest'} → ${action}`).toBe(expected);
  }
}

describe('rbac — guest', () => {
  it('can browse, scan and order via QR', () => {
    expectAll(
      null,
      [
        'venue:read',
        'menu:read',
        'review:read',
        'event:read',
        'qr:scan',
        'analytics:track',
        'order:create',
      ],
      true,
    );
    expectAll(GUEST, ['venue:read', 'qr:scan'], true);
  });
  it('cannot do anything that needs an account', () => {
    expectAll(
      null,
      ['favorite:manage', 'follow:manage', 'review:create', 'notification:read', 'business:create'],
      false,
    );
    expectAll(null, ['menu:write', 'order:board', 'admin:access', 'venue:verify'], false);
    expect(can(null, 'review:update_own', { userId: 'x' })).toBe(false);
  });
});

describe('rbac — customer', () => {
  it('has guest abilities plus favorites, follows, reviews, notifications', () => {
    expectAll(
      customer,
      [
        'venue:read',
        'order:create',
        'favorite:manage',
        'follow:manage',
        'review:create',
        'review:report',
        'notification:read',
        'push_token:register',
        'business:create',
      ],
      true,
    );
  });
  it('can only touch their own reviews, orders and account', () => {
    expect(can(customer, 'review:update_own', { userId: 'u-customer' })).toBe(true);
    expect(can(customer, 'review:delete_own', { userId: 'u-customer' })).toBe(true);
    expect(can(customer, 'order:read_own', { userId: 'u-customer' })).toBe(true);
    expect(can(customer, 'account:delete', { userId: 'u-customer' })).toBe(true);
    expect(can(customer, 'review:update_own', { userId: 'someone-else' })).toBe(false);
    expect(can(customer, 'order:read_own', { userId: 'someone-else' })).toBe(false);
    expect(can(customer, 'review:update_own')).toBe(false);
  });
  it('has no business or admin access', () => {
    expectAll(
      customer,
      [
        'menu:write',
        'venue:update',
        'order:board',
        'review:reply',
        'analytics:read',
        'boost:purchase',
        'physical_menu:order',
      ],
      false,
    );
    expectAll(customer, ['admin:access', 'review:moderate', 'user:ban'], false);
    expect(hasDashboardAccess(customer)).toBe(false);
  });
});

describe('rbac — business owner', () => {
  it('manages everything in their own business', () => {
    const businessActions = ALL_ACTIONS.filter(
      (a) =>
        a.startsWith('business:') ||
        a.startsWith('venue:') ||
        a.startsWith('menu:') ||
        a.startsWith('hours:') ||
        a.startsWith('table:') ||
        a.startsWith('staff:') ||
        a.startsWith('subscription:') ||
        a.startsWith('billing:') ||
        a.startsWith('physical_menu:') ||
        a.startsWith('boost:') ||
        a.startsWith('banner:'),
    ).filter(
      (a) =>
        !(
          [
            'venue:verify',
            'venue:suspend',
            'venue:impersonate',
            'boost:admin',
            'banner:approve',
            'physical_menu:fulfil',
            'business:create',
            'venue:read',
            'menu:read',
          ] as string[]
        ).includes(a),
    );
    expect(businessActions.length).toBeGreaterThan(20);
    expectAll(owner, businessActions, true);
    expectAll(
      owner,
      [
        'order:board',
        'order:update_status',
        'order:export',
        'review:reply',
        'analytics:read',
        'event:write',
        'photo:write',
      ],
      true,
    );
    expect(scopedRole(owner, venue)).toBe('owner');
    expect(hasDashboardAccess(owner)).toBe(true);
  });
  it('cannot touch another business (ownership check)', () => {
    expectAll(
      owner,
      [
        'venue:update',
        'menu:write',
        'order:board',
        'venue:delete',
        'boost:purchase',
        'physical_menu:order',
      ],
      false,
      otherVenue,
    );
    expect(scopedRole(owner, otherVenue)).toBe('customer');
  });
  it('is denied when the resource is missing (deny by default)', () => {
    expect(can(owner, 'menu:write')).toBe(false);
    expect(can(owner, 'menu:write', {})).toBe(false);
  });
  it('is not an admin', () => {
    expectAll(
      owner,
      [
        'admin:access',
        'venue:verify',
        'venue:suspend',
        'banner:approve',
        'physical_menu:fulfil',
        'plan:manage',
        'audit:read',
      ],
      false,
    );
  });
});

describe('rbac — staff: manager', () => {
  it('does everything except billing and deleting the venue', () => {
    expectAll(
      manager,
      [
        'venue:update',
        'venue:publish',
        'venue:settings',
        'hours:write',
        'menu:write',
        'menu:bulk_price',
        'menu:availability',
        'event:write',
        'table:write',
        'order:board',
        'order:update_status',
        'order:settings',
        'order:export',
        'review:reply',
        'analytics:read',
        'staff:manage',
        'boost:read',
        'physical_menu:order',
        'physical_menu:approve_proof',
        'physical_menu:mark_synced',
      ],
      true,
    );
    expectAll(
      manager,
      [
        'venue:delete',
        'billing:manage',
        'subscription:manage',
        'boost:purchase',
        'banner:submit',
        'physical_menu:pay',
        'business:update',
        'business:delete',
        'venue:create',
      ],
      false,
    );
    expect(scopedRole(manager, venue)).toBe('manager');
  });
  it('only at their venue', () => {
    expectAll(manager, ['venue:update', 'menu:write', 'order:board'], false, otherVenue);
    expectAll(manager, ['venue:update', 'menu:write'], false, {
      businessId: 'biz1',
      venueId: 'v2',
    });
  });
});

describe('rbac — staff: waiter', () => {
  it('uses the order board and marks items unavailable', () => {
    expectAll(
      waiter,
      [
        'order:board',
        'order:update_status',
        'order:history',
        'menu:availability',
        'table:read',
        'venue:read_private',
        'physical_menu:swap_guide',
      ],
      true,
    );
  });
  it('cannot edit the menu, events, settings or see analytics', () => {
    expectAll(
      waiter,
      [
        'menu:write',
        'menu:bulk_price',
        'event:write',
        'venue:update',
        'venue:settings',
        'hours:write',
        'order:settings',
        'order:export',
        'review:reply',
        'analytics:read',
        'staff:manage',
        'table:write',
        'boost:purchase',
        'physical_menu:order',
      ],
      false,
    );
  });
});

describe('rbac — staff: editor', () => {
  it('edits the menu and events only', () => {
    expectAll(
      editor,
      [
        'menu:write',
        'menu:import',
        'menu:translate',
        'menu:bulk_price',
        'menu:availability',
        'event:write',
        'photo:write',
        'physical_menu:read',
        'physical_menu:mark_synced',
      ],
      true,
    );
    expectAll(
      editor,
      [
        'order:board',
        'order:update_status',
        'venue:update',
        'venue:settings',
        'hours:write',
        'table:write',
        'review:reply',
        'analytics:read',
        'staff:manage',
        'boost:purchase',
        'billing:manage',
        'physical_menu:order',
      ],
      false,
    );
  });
});

describe('rbac — admin', () => {
  it('can do everything, on any resource', () => {
    for (const action of ALL_ACTIONS) {
      expect(can(admin, action, otherVenue), action).toBe(true);
      expect(can(admin, action), action).toBe(true);
    }
    expect(scopedRole(admin, venue)).toBe('admin');
    expect(allowedActions(admin)).toHaveLength(ALL_ACTIONS.length);
    expect(hasDashboardAccess(admin)).toBe(true);
  });
});

describe('rbac — banned users and helpers', () => {
  it('banned users keep read-only public access', () => {
    expectAll(banned, ['venue:read', 'menu:read', 'review:read'], true);
    expectAll(
      banned,
      ['order:create', 'review:create', 'favorite:manage', 'menu:write', 'venue:update'],
      false,
    );
    expect(can({ ...admin, banned: true }, 'admin:access')).toBe(false);
    expect(hasDashboardAccess(banned)).toBe(false);
  });
  it('assertCan throws ForbiddenError', () => {
    expect(() => assertCan(customer, 'menu:write', venue)).toThrow(ForbiddenError);
    expect(() => assertCan(owner, 'menu:write', venue)).not.toThrow();
  });
  it('the action list has no duplicates', () => {
    expect(new Set(ALL_ACTIONS).size).toBe(ALL_ACTIONS.length);
  });
});
