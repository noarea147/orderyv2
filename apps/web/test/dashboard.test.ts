/**
 * Dashboard read models: home overview, physical-menu sync state and item price history
 * (`/api/v1/biz/venues/:id/overview`, `/physical-sync`, `/api/v1/biz/items/:id/price-history`).
 */
import { prisma } from '@ordery/db';
import { SEED_MAIN_VENUE } from '@ordery/db/seed-constants';
import { beforeAll, describe, expect, it } from 'vitest';
import { GET as priceHistory } from '@/app/api/v1/biz/items/[itemId]/price-history/route';
import { PATCH as patchPrice } from '@/app/api/v1/biz/items/[itemId]/price/route';
import { POST as createItem } from '@/app/api/v1/biz/items/route';
import { POST as createSection } from '@/app/api/v1/biz/menus/[menuId]/sections/route';
import { GET as menuTree } from '@/app/api/v1/biz/venues/[venueId]/menus/route';
import { GET as overview } from '@/app/api/v1/biz/venues/[venueId]/overview/route';
import { GET as physicalSync } from '@/app/api/v1/biz/venues/[venueId]/physical-sync/route';
import { newOwner, type TestOwner } from './biz-helpers';
import { call, type ErrorBody } from './helpers';

interface Overview {
  venue: { id: string; status: string };
  openStatus: { isOpen: boolean; reason: string };
  today: { orders: number; pending: number; revenueMillimes: number };
  reviews: { unreplied: number; reviewCount: number };
  views7d: number;
  physical: { menusOutOfSync: number; pricesOutOfSync: number; firstOrderId: string | null };
  checklist: { ready: boolean; missing: string[]; score: number };
  nextActions: { key: string; href: string; count?: number; item?: string }[];
  features: { ordering: boolean; events: boolean };
}

const MAIN = SEED_MAIN_VENUE.id;

describe('dashboard overview', () => {
  it('summarises the demo venue for its owner', async () => {
    const res = await call<Overview>(overview, `/api/v1/biz/venues/${MAIN}/overview`, {
      as: 'owner1',
      params: { venueId: MAIN },
    });
    expect(res.status).toBe(200);
    expect(res.body.venue.id).toBe(MAIN);
    expect(res.body.features).toEqual({ ordering: true, events: true });
    expect(res.body.checklist.missing).toEqual([]);
    // The seed has an out-of-sync wall board with exactly 3 price changes.
    expect(res.body.physical.menusOutOfSync).toBeGreaterThanOrEqual(1);
    expect(res.body.physical.pricesOutOfSync).toBeGreaterThanOrEqual(3);
    expect(res.body.nextActions.some((a) => a.key === 'outOfSync' && a.href.includes('/swap-guide'))).toBe(true);
    expect(Number.isInteger(res.body.today.revenueMillimes)).toBe(true);
    expect(res.body.views7d).toBeGreaterThanOrEqual(0);
  });

  it('filters actions by staff role and hides analytics from waiters', async () => {
    const waiter = await call<Overview>(overview, `/api/v1/biz/venues/${MAIN}/overview`, {
      as: 'waiter',
      params: { venueId: MAIN },
    });
    expect(waiter.status).toBe(200);
    expect(waiter.body.views7d).toBe(0);
    expect(waiter.body.nextActions.every((a) => !['replyReviews', 'checklist', 'addTables', 'publish'].includes(a.key))).toBe(true);
  });

  it('is private to the venue team', async () => {
    const stranger = await call<ErrorBody>(overview, `/api/v1/biz/venues/${MAIN}/overview`, {
      as: 'owner2',
      params: { venueId: MAIN },
    });
    expect(stranger.status).toBe(404);
    const guest = await call<ErrorBody>(overview, `/api/v1/biz/venues/${MAIN}/overview`, { params: { venueId: MAIN } });
    expect(guest.status).toBe(401);
  });

  it('guides a fresh draft venue through its checklist', async () => {
    const owner = await newOwner('free');
    const res = await call<Overview>(
      overview,
      `/api/v1/biz/venues/${owner.venueId}/overview`,
      owner.as({ params: { venueId: owner.venueId } }),
    );
    expect(res.status).toBe(200);
    expect(res.body.venue.status).toBe('draft');
    expect(res.body.checklist.ready).toBe(false);
    expect(res.body.checklist.missing).toEqual(expect.arrayContaining(['hours', 'menu', 'cover']));
    expect(res.body.features.ordering).toBe(false);
    expect(res.body.openStatus.reason).toBe('no_hours');
    const checklistActions = res.body.nextActions.filter((a) => a.key === 'checklist').map((a) => a.item);
    expect(checklistActions).toContain('hours');
    expect(res.body.physical.menusOutOfSync).toBe(0);
  });
});

describe('physical sync state', () => {
  it('reports the seeded out-of-sync wall board', async () => {
    const res = await call<{ menusOutOfSync: number; pricesOutOfSync: number; firstOrderId: string | null }>(
      physicalSync,
      `/api/v1/biz/venues/${MAIN}/physical-sync`,
      { as: 'editor', params: { venueId: MAIN } },
    );
    expect(res.status).toBe(200);
    expect(res.body.menusOutOfSync).toBeGreaterThanOrEqual(1);
    expect(res.body.firstOrderId).toBeTruthy();
  });
});

describe('item price history', () => {
  let owner: TestOwner;
  let itemId: string;

  beforeAll(async () => {
    owner = await newOwner('premium');
    const tree = await call<{ menus: { id: string }[] }>(
      menuTree,
      `/api/v1/biz/venues/${owner.venueId}/menus`,
      owner.as({ params: { venueId: owner.venueId } }),
    );
    const menuId = tree.body.menus[0]?.id ?? '';
    const section = await call<{ id: string }>(
      createSection,
      `/api/v1/biz/menus/${menuId}/sections`,
      owner.as({ method: 'POST', params: { menuId }, body: { name: { fr: 'Boissons chaudes' } } }),
    );
    const item = await call<{ id: string }>(
      createItem,
      '/api/v1/biz/items',
      owner.as({ method: 'POST', body: { sectionId: section.body.id, name: { fr: 'Capucin' }, priceMillimes: 2500 } }),
    );
    itemId = item.body.id;
  });

  it('lists every price change newest first', async () => {
    for (const price of [2800, 3000]) {
      const res = await call(patchPrice, `/api/v1/biz/items/${itemId}/price`, owner.as({ method: 'PATCH', params: { itemId }, body: { priceMillimes: price } }));
      expect(res.status).toBe(200);
    }
    const res = await call<{ items: { oldMillimes: number; newMillimes: number; changedBy: string | null }[] }>(
      priceHistory,
      `/api/v1/biz/items/${itemId}/price-history`,
      owner.as({ params: { itemId } }),
    );
    expect(res.status).toBe(200);
    expect(res.body.items.map((r) => [r.oldMillimes, r.newMillimes])).toEqual([
      [2800, 3000],
      [2500, 2800],
    ]);
    expect(res.body.items[0]?.changedBy).toBe('Test Owner');
  });

  it('is limited to people who edit the menu', async () => {
    const seeded = await prisma.menuItem.findFirstOrThrow({ where: { section: { menu: { venueId: MAIN } } } });
    const waiter = await call<ErrorBody>(priceHistory, `/api/v1/biz/items/${seeded.id}/price-history`, {
      as: 'waiter',
      params: { itemId: seeded.id },
    });
    expect(waiter.status).toBe(403);
    const stranger = await call<ErrorBody>(priceHistory, `/api/v1/biz/items/${itemId}/price-history`, {
      as: 'owner1',
      params: { itemId },
    });
    expect(stranger.status).toBe(404);
  });
});
