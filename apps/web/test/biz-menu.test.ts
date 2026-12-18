import { prisma } from '@ordery/db';
import { SEED_MAIN_VENUE } from '@ordery/db/seed-constants';
import { priceToTiles } from '@ordery/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { PATCH as patchAvailability } from '@/app/api/v1/biz/items/[itemId]/availability/route';
import { PATCH as patchPrice } from '@/app/api/v1/biz/items/[itemId]/price/route';
import { DELETE as deleteItem, PATCH as patchItem } from '@/app/api/v1/biz/items/[itemId]/route';
import { POST as createItem } from '@/app/api/v1/biz/items/route';
import { POST as createSection } from '@/app/api/v1/biz/menus/[menuId]/sections/route';
import { POST as reorderItems } from '@/app/api/v1/biz/sections/[sectionId]/items/reorder/route';
import { POST as bulkPrice } from '@/app/api/v1/biz/venues/[venueId]/bulk-price/route';
import { POST as bulkPreview } from '@/app/api/v1/biz/venues/[venueId]/bulk-price/preview/route';
import { GET as menuTree, POST as createMenu } from '@/app/api/v1/biz/venues/[venueId]/menus/route';
import { POST as resetAvailability } from '@/app/api/v1/biz/venues/[venueId]/availability/reset/route';
import { PATCH as patchVariant } from '@/app/api/v1/biz/variants/[variantId]/route';
import { runDailyAvailabilityReset } from '@/server/biz/jobs';
import { markPhysicalMenusOutOfSync } from '@/server/physical-menu-sync';
import { newOwner, type TestOwner } from './biz-helpers';
import { call, type ErrorBody } from './helpers';

interface Item {
  id: string;
  sectionId: string;
  priceMillimes: number;
  available: boolean;
  variants: { id: string; name: string; priceMillimes: number }[];
}

let owner: TestOwner;
let menuId: string;
let coffee: string;
let tea: string;
const items: Record<string, Item> = {};

async function addItem(
  sectionId: string,
  fr: string,
  priceMillimes: number,
  variants: { name: string; priceMillimes: number }[] = [],
) {
  const result = await call<Item>(
    createItem,
    '/api/v1/biz/items',
    owner.as({
      method: 'POST',
      body: { sectionId, name: { fr }, priceMillimes, variants },
    }),
  );
  expect(result.status, JSON.stringify(result.body)).toBe(201);
  return result.body;
}

beforeAll(async () => {
  owner = await newOwner('premium', 'Menu Lab');
  menuId = (await prisma.menu.findFirstOrThrow({ where: { venueId: owner.venueId } })).id;
  const mk = async (fr: string) =>
    (
      await call<{ id: string }>(
        createSection,
        `/api/v1/biz/menus/${menuId}/sections`,
        owner.as({
          method: 'POST',
          params: { menuId },
          body: { name: { fr } },
        }),
      )
    ).body.id;
  coffee = await mk('Cafés');
  tea = await mk('Thés');
  items.express = await addItem(coffee, 'Express', 1800);
  items.capucin = await addItem(coffee, 'Capucin', 2200);
  items.creme = await addItem(coffee, 'Café crème', 3000, [
    { name: 'Petit', priceMillimes: 3000 },
    { name: 'Grand', priceMillimes: 3800 },
  ]);
  items.menthe = await addItem(tea, 'Thé à la menthe', 2500);
});

describe('menu tree', () => {
  it('returns menus, sections, items and plan usage', async () => {
    const tree = await call<{
      menus: { sections: { items: unknown[] }[] }[];
      usage: { items: { count: number } };
    }>(
      menuTree,
      `/api/v1/biz/venues/${owner.venueId}/menus`,
      owner.as({ params: { venueId: owner.venueId } }),
    );
    expect(tree.status).toBe(200);
    expect(tree.body.menus[0]?.sections.map((s) => s.items.length)).toEqual([3, 1]);
    expect(tree.body.usage.items.count).toBe(4);
  });

  it('waiters can read the tree but not create menus', async () => {
    const params = { venueId: SEED_MAIN_VENUE.id };
    expect((await call(menuTree, '/x', { as: 'waiter', params })).status).toBe(200);
    expect(
      (
        await call(createMenu, '/x', {
          as: 'waiter',
          method: 'POST',
          params,
          body: { name: 'Brunch' },
        })
      ).status,
    ).toBe(403);
  });
});

describe('item RBAC (seeded demo venue)', () => {
  it('waiter toggles availability but cannot edit prices; editor can', async () => {
    const item = await prisma.menuItem.findFirstOrThrow({
      where: { section: { menu: { venueId: SEED_MAIN_VENUE.id } }, variants: { none: {} } },
      orderBy: { id: 'asc' },
    });
    const params = { itemId: item.id };
    const off = await call<Item>(patchAvailability, '/x', {
      as: 'waiter',
      method: 'PATCH',
      params,
      body: { available: false },
    });
    expect(off.status).toBe(200);
    expect(off.body.available).toBe(false);
    expect(
      (
        await call(patchAvailability, '/x', {
          as: 'waiter',
          method: 'PATCH',
          params,
          body: { available: true },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await call(patchPrice, '/x', {
          as: 'waiter',
          method: 'PATCH',
          params,
          body: { priceMillimes: 9000 },
        })
      ).status,
    ).toBe(403);
    expect(
      (await call(patchItem, '/x', { as: 'waiter', method: 'PATCH', params, body: { tags: [] } }))
        .status,
    ).toBe(403);
    const same = await call(patchPrice, '/x', {
      as: 'editor',
      method: 'PATCH',
      params,
      body: { priceMillimes: item.priceMillimes },
    });
    expect(same.status).toBe(200);
    expect(
      (
        await call(patchPrice, '/x', {
          as: 'owner2',
          method: 'PATCH',
          params,
          body: { priceMillimes: 1 },
        })
      ).status,
    ).toBe(404);
  });
});

describe('price changes and physical menu sync', () => {
  let orderId: string;

  beforeAll(async () => {
    // A delivered wall board printed with the current prices (width 2, full format).
    const order = await prisma.physicalMenuOrder.create({
      data: {
        venueId: owner.venueId,
        size: 'A2',
        material: 'pvc_forex',
        priceMillimes: 120_000,
        status: 'delivered',
        menuId,
        sectionsIncluded: [coffee],
        itemsIncluded: [items.express!.id, items.capucin!.id, items.creme!.id],
        priceFormat: 'full',
        slotWidth: 2,
      },
    });
    orderId = order.id;
    const slots = [
      { itemId: items.express!.id, variantId: null, label: { fr: 'Express' }, price: 1800 },
      { itemId: items.capucin!.id, variantId: null, label: { fr: 'Capucin' }, price: 2200 },
      ...items.creme!.variants.map((v) => ({
        itemId: items.creme!.id,
        variantId: v.id,
        label: { fr: `Café crème — ${v.name}` },
        price: v.priceMillimes,
      })),
    ];
    await prisma.physicalMenuSlot.createMany({
      data: slots.map((s, slotIndex) => ({
        physicalMenuOrderId: order.id,
        itemId: s.itemId,
        variantId: s.variantId,
        slotIndex,
        label: s.label,
        printedMillimes: s.price,
        currentTiles: priceToTiles(s.price, 'full', 2),
      })),
    });
    await markPhysicalMenusOutOfSync({ venueId: owner.venueId }, { notify: false });
  });

  async function syncState() {
    return prisma.physicalMenuOrder.findUniqueOrThrow({
      where: { id: orderId },
      select: { outOfSyncCount: true, layoutChanged: true },
    });
  }

  it('starts in sync', async () => {
    expect(await syncState()).toEqual({ outOfSyncCount: 0, layoutChanged: false });
  });

  it('an inline price edit logs a PriceChange and flags the physical menu; reverting clears it', async () => {
    const params = { itemId: items.express!.id };
    const up = await call<Item>(
      patchPrice,
      '/x',
      owner.as({ method: 'PATCH', params, body: { priceMillimes: 2000 } }),
    );
    expect(up.status).toBe(200);
    const change = await prisma.priceChange.findFirstOrThrow({
      where: { itemId: items.express!.id },
      orderBy: { changedAt: 'desc' },
    });
    expect(change).toMatchObject({
      venueId: owner.venueId,
      oldMillimes: 1800,
      newMillimes: 2000,
      changedById: owner.userId,
    });
    expect(await syncState()).toEqual({ outOfSyncCount: 1, layoutChanged: false });

    // A variant price change counts too.
    const grand = items.creme!.variants.find((v) => v.name === 'Grand')!;
    await call(
      patchVariant,
      '/x',
      owner.as({ method: 'PATCH', params: { variantId: grand.id }, body: { priceMillimes: 4000 } }),
    );
    expect(await prisma.priceChange.count({ where: { variantId: grand.id } })).toBe(1);
    expect((await syncState()).outOfSyncCount).toBe(2);

    await call(
      patchPrice,
      '/x',
      owner.as({ method: 'PATCH', params, body: { priceMillimes: 1800 } }),
    );
    await call(
      patchVariant,
      '/x',
      owner.as({ method: 'PATCH', params: { variantId: grand.id }, body: { priceMillimes: 3800 } }),
    );
    expect(await syncState()).toEqual({ outOfSyncCount: 0, layoutChanged: false });
    // Unchanged prices are not logged.
    const before = await prisma.priceChange.count({ where: { venueId: owner.venueId } });
    await call(
      patchPrice,
      '/x',
      owner.as({ method: 'PATCH', params, body: { priceMillimes: 1800 } }),
    );
    expect(await prisma.priceChange.count({ where: { venueId: owner.venueId } })).toBe(before);
  });

  it('adding an item to a printed section, or renaming a printed item, flags "layout changed"', async () => {
    const extra = await addItem(coffee, 'Cortado', 2600);
    expect((await syncState()).layoutChanged).toBe(true);
    await call(deleteItem, '/x', owner.as({ method: 'DELETE', params: { itemId: extra.id } }));
    expect((await syncState()).layoutChanged).toBe(false);

    await call(
      patchItem,
      '/x',
      owner.as({
        method: 'PATCH',
        params: { itemId: items.capucin!.id },
        body: { name: { fr: 'Capucin maison' } },
      }),
    );
    expect((await syncState()).layoutChanged).toBe(true);
    await call(
      patchItem,
      '/x',
      owner.as({
        method: 'PATCH',
        params: { itemId: items.capucin!.id },
        body: { name: { fr: 'Capucin' } },
      }),
    );
    expect((await syncState()).layoutChanged).toBe(false);
  });

  it('bulk preview computes +10% rounded to 500 without saving', async () => {
    const params = { venueId: owner.venueId };
    const body = {
      itemIds: [items.express!.id, items.creme!.id],
      mode: 'percent',
      value: 10,
      roundTo: 500,
    };
    const preview = await call<{
      preview: boolean;
      rows: { variantId: string | null; oldMillimes: number; newMillimes: number }[];
    }>(bulkPreview, '/x', owner.as({ method: 'POST', params, body }));
    expect(preview.status).toBe(200);
    expect(preview.body.preview).toBe(true);
    // 1800 → 1980 → 2000 · 3000 → 3300 → 3500 · Petit 3000 → 3500 · Grand 3800 → 4180 → 4000
    expect(preview.body.rows.map((r) => [r.oldMillimes, r.newMillimes])).toEqual([
      [1800, 2000],
      [3000, 3500],
      [3000, 3500],
      [3800, 4000],
    ]);
    expect(
      (await prisma.menuItem.findUniqueOrThrow({ where: { id: items.express!.id } })).priceMillimes,
    ).toBe(1800);
  });

  it('bulk apply saves, logs one PriceChange per changed row and flags the physical menu', async () => {
    const params = { venueId: owner.venueId };
    const before = await prisma.priceChange.count({ where: { venueId: owner.venueId } });
    const result = await call<{ preview: boolean; changed: number; physicalMenusAffected: number }>(
      bulkPrice,
      '/x',
      owner.as({
        method: 'POST',
        params,
        body: {
          itemIds: [items.express!.id, items.capucin!.id],
          mode: 'amount',
          value: 300,
          roundTo: 100,
        },
      }),
    );
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ preview: false, changed: 2, physicalMenusAffected: 1 });
    expect(await prisma.priceChange.count({ where: { venueId: owner.venueId } })).toBe(before + 2);
    expect(
      (await prisma.menuItem.findUniqueOrThrow({ where: { id: items.capucin!.id } })).priceMillimes,
    ).toBe(2500);
    expect((await syncState()).outOfSyncCount).toBe(2);
  });

  it('bulk update rejects items of another venue and editors of other venues', async () => {
    const foreign = await prisma.menuItem.findFirstOrThrow({
      where: { section: { menu: { venueId: SEED_MAIN_VENUE.id } } },
    });
    const result = await call<ErrorBody>(
      bulkPrice,
      '/x',
      owner.as({
        method: 'POST',
        params: { venueId: owner.venueId },
        body: { itemIds: [foreign.id], mode: 'percent', value: 5 },
      }),
    );
    expect(result.status).toBe(400);
    expect(
      (
        await call(bulkPrice, '/x', {
          as: 'waiter',
          method: 'POST',
          params: { venueId: SEED_MAIN_VENUE.id },
          body: { itemIds: [foreign.id], mode: 'percent', value: 5, preview: true },
        })
      ).status,
    ).toBe(403);
  });
});

describe('reorder and move', () => {
  it('drags an item to another section and keeps both orders compact', async () => {
    const params = { sectionId: tea };
    const result = await call(
      reorderItems,
      '/x',
      owner.as({ method: 'POST', params, body: { ids: [items.capucin!.id, items.menthe!.id] } }),
    );
    expect(result.status).toBe(200);
    const teaItems = await prisma.menuItem.findMany({
      where: { sectionId: tea },
      orderBy: { order: 'asc' },
    });
    expect(teaItems.map((i) => [i.id, i.order])).toEqual([
      [items.capucin!.id, 0],
      [items.menthe!.id, 1],
    ]);
    const coffeeItems = await prisma.menuItem.findMany({
      where: { sectionId: coffee },
      orderBy: { order: 'asc' },
    });
    expect(coffeeItems.map((i) => i.order)).toEqual([0, 1]);
  });
});

describe('plan limits', () => {
  it('free plan: the 61st item is refused with PLAN_LIMIT', async () => {
    const free = await newOwner('free', 'Free Café');
    const menu = await prisma.menu.findFirstOrThrow({ where: { venueId: free.venueId } });
    const section = await prisma.menuSection.create({
      data: { menuId: menu.id, name: { fr: 'Tout' } },
    });
    await prisma.menuItem.createMany({
      data: Array.from({ length: 60 }, (_, i) => ({
        sectionId: section.id,
        name: { fr: `Item ${i}` },
        priceMillimes: 1000,
        order: i,
      })),
    });
    const result = await call<ErrorBody>(
      createItem,
      '/x',
      free.as({
        method: 'POST',
        body: { sectionId: section.id, name: { fr: 'One more' }, priceMillimes: 1000 },
      }),
    );
    expect(result.status).toBe(402);
    expect(result.body.error.details).toMatchObject({ resource: 'items', limit: 60 });
    const menus = await call<ErrorBody>(
      createMenu,
      '/x',
      free.as({ method: 'POST', params: { venueId: free.venueId }, body: { name: 'Brunch' } }),
    );
    expect(menus.status).toBe(402);
  });
});

describe('availability reset', () => {
  it('manual reset brings every item back', async () => {
    await prisma.menuItem.updateMany({ where: { sectionId: coffee }, data: { available: false } });
    const result = await call<{ updated: number }>(
      resetAvailability,
      '/x',
      owner.as({ method: 'POST', params: { venueId: owner.venueId } }),
    );
    expect(result.body.updated).toBeGreaterThan(0);
    expect(await prisma.menuItem.count({ where: { sectionId: coffee, available: false } })).toBe(0);
  });

  it('nightly job resets items sold out before midnight only, for opted-in venues, idempotently', async () => {
    await prisma.venue.update({
      where: { id: owner.venueId },
      data: { resetAvailabilityAtMidnight: true },
    });
    const now = new Date();
    const yesterday = new Date(now.getTime() - 30 * 3_600_000);
    await prisma.menuItem.update({
      where: { id: items.express!.id },
      data: { available: false, updatedAt: yesterday },
    });
    await prisma.menuItem.update({ where: { id: items.menthe!.id }, data: { available: false } }); // sold out "now"
    const first = await runDailyAvailabilityReset(now, { venueIds: [owner.venueId] });
    expect(first.items).toBeGreaterThanOrEqual(1);
    expect(
      (await prisma.menuItem.findUniqueOrThrow({ where: { id: items.express!.id } })).available,
    ).toBe(true);
    expect(
      (await prisma.menuItem.findUniqueOrThrow({ where: { id: items.menthe!.id } })).available,
    ).toBe(false);
    const again = await runDailyAvailabilityReset(now, { venueIds: [owner.venueId] });
    expect(
      (await prisma.menuItem.findUniqueOrThrow({ where: { id: items.menthe!.id } })).available,
    ).toBe(false);
    expect(again.items).toBe(0);
  });
});
