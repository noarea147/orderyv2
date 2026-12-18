import { prisma } from '@ordery/db';
import { SEED_FREE_VENUE, SEED_MAIN_VENUE, SEED_PRO_VENUE } from '@ordery/db/seed-constants';
import { describe, expect, it } from 'vitest';
import { ApiError } from '@/server/errors';
import { assertPlanFeature, assertPlanLimit, countPlanResource, getBusinessPlan, getVenuePlan } from '@/server/plan';
import { route } from '@/server/api';
import { call, type ErrorBody } from './helpers';

const FREE_BUSINESS = 'seed_business_3';
const PRO_BUSINESS = 'seed_business_2';
const PREMIUM_BUSINESS = 'seed_business_1';

async function planError(run: () => Promise<unknown>): Promise<ApiError> {
  try {
    await run();
  } catch (error) {
    if (error instanceof ApiError) return error;
    throw error;
  }
  throw new Error('expected an ApiError');
}

describe('plans of the seeded businesses', () => {
  it('resolves plan codes and limits from the database', async () => {
    expect((await getBusinessPlan(FREE_BUSINESS)).code).toBe('free');
    expect((await getBusinessPlan(PRO_BUSINESS)).code).toBe('pro');
    expect((await getBusinessPlan(PREMIUM_BUSINESS)).code).toBe('premium');
    expect((await getVenuePlan(SEED_FREE_VENUE.id)).code).toBe('free');
    expect((await getVenuePlan(SEED_MAIN_VENUE.id)).code).toBe('premium');
  });
});

describe('assertPlanLimit', () => {
  it('free plan: a second venue is refused with PLAN_LIMIT (402)', async () => {
    expect(await countPlanResource(FREE_BUSINESS, 'venues', undefined)).toBe(1);
    const error = await planError(() => assertPlanLimit(FREE_BUSINESS, 'venues'));
    expect(error.code).toBe('PLAN_LIMIT');
    expect(error.status).toBe(402);
    expect(error.details).toMatchObject({ resource: 'venues', limit: 1, current: 1, plan: 'free' });
  });

  it('free plan: a second menu is refused, items are counted against 60', async () => {
    const error = await planError(() => assertPlanLimit(FREE_BUSINESS, 'menus', { venueId: SEED_FREE_VENUE.id }));
    expect(error.code).toBe('PLAN_LIMIT');

    const items = await countPlanResource(FREE_BUSINESS, 'items', SEED_FREE_VENUE.id);
    expect(items).toBeGreaterThan(0);
    expect(items).toBeLessThanOrEqual(60);
    const room = 60 - items;
    if (room > 0) {
      const ok = await assertPlanLimit(FREE_BUSINESS, 'items', { venueId: SEED_FREE_VENUE.id, adding: room });
      expect(ok.remaining).toBe(0);
    }
    const tooMany = await planError(() =>
      assertPlanLimit(FREE_BUSINESS, 'items', { venueId: SEED_FREE_VENUE.id, adding: room + 1 }),
    );
    expect(tooMany.details).toMatchObject({ resource: 'items', limit: 60, current: items });
  });

  it('premium plan: unlimited venues and items (remaining = null)', async () => {
    expect((await assertPlanLimit(PREMIUM_BUSINESS, 'venues', { adding: 100 })).remaining).toBeNull();
    const items = await assertPlanLimit(PREMIUM_BUSINESS, 'items', { venueId: SEED_MAIN_VENUE.id, adding: 1000 });
    expect(items.remaining).toBeNull();
  });

  it('pro plan: 3 venues', async () => {
    const current = await countPlanResource(PRO_BUSINESS, 'venues', undefined);
    expect(current).toBeLessThanOrEqual(3);
    const error = await planError(() => assertPlanLimit(PRO_BUSINESS, 'venues', { adding: 3 - current + 1 }));
    expect(error.details).toMatchObject({ limit: 3, plan: 'pro' });
  });

  it('works inside a transaction (count + insert are consistent)', async () => {
    await prisma.$transaction(async (tx) => {
      const result = await assertPlanLimit(PREMIUM_BUSINESS, 'menus', { venueId: SEED_MAIN_VENUE.id, db: tx });
      expect(result.plan.code).toBe('premium');
    });
  });

  it('per-venue resources need a venueId', async () => {
    await expect(assertPlanLimit(FREE_BUSINESS, 'items')).rejects.toThrow(/venueId/);
  });
});

describe('assertPlanFeature', () => {
  it('ordering: refused on free, allowed on pro and premium', async () => {
    const error = await planError(() => assertPlanFeature(FREE_BUSINESS, 'ordering'));
    expect(error.code).toBe('PLAN_FEATURE');
    expect(error.status).toBe(402);
    expect(error.details).toMatchObject({ feature: 'ordering', plan: 'free' });
    expect((await assertPlanFeature(PRO_BUSINESS, 'ordering')).code).toBe('pro');
    expect((await getVenuePlan(SEED_PRO_VENUE.id)).code).toBe('pro');
  });

  it('CSV export is premium-only', async () => {
    expect((await planError(() => assertPlanFeature(PRO_BUSINESS, 'csvExport'))).code).toBe('PLAN_FEATURE');
    expect((await assertPlanFeature(PREMIUM_BUSINESS, 'csvExport')).code).toBe('premium');
  });
});

describe('through route()', () => {
  it('a plan limit surfaces as a 402 envelope', async () => {
    const handler = route({
      auth: 'user',
      handler: async () => {
        await assertPlanLimit(FREE_BUSINESS, 'venues');
        return { ok: true };
      },
    });
    const result = await call<ErrorBody>(handler, '/api/v1/biz/venues', { method: 'POST', as: 'owner3', body: {} });
    expect(result.status).toBe(402);
    expect(result.body.error.code).toBe('PLAN_LIMIT');
    expect(result.body.error.details).toMatchObject({ resource: 'venues', plan: 'free' });
  });
});
