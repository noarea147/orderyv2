import { DEFAULT_PLAN_PRICES_MILLIMES, PLAN_CODES } from '@ordery/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedReferenceData } from '../prisma/seed/reference';
import { createPrismaClient, getPricingConfig, type PrismaClient } from '../src';
import { SEED_NOW } from './global-setup';

const ROLLBACK = new Error('rollback');

/** Runs `fn` in a transaction that is always rolled back: the seeded data stays as it was. */
async function sandbox(
  prisma: PrismaClient,
  fn: (tx: PrismaClient) => Promise<void>,
): Promise<void> {
  await prisma
    .$transaction(
      async (tx) => {
        await fn(tx as unknown as PrismaClient);
        throw ROLLBACK;
      },
      { timeout: 30_000 },
    )
    .catch((err: unknown) => {
      if (err !== ROLLBACK) throw err;
    });
}

describe('seedReferenceData (pnpm db:bootstrap)', () => {
  let prisma: PrismaClient;
  beforeAll(() => {
    prisma = createPrismaClient({ url: process.env.ORDERY_TEST_DATABASE_URL });
  });
  afterAll(() => prisma.$disconnect());

  it('makes an empty, migrated database usable, with no demo account or venue', async () => {
    await sandbox(prisma, async (tx) => {
      await tx.$executeRawUnsafe(
        'TRUNCATE "Plan", "PlatformConfig", "ContentItem", "Neighborhood", "RamadanPeriod", "PhysicalMenuTemplate", "user" CASCADE',
      );
      const { filled } = await seedReferenceData(tx, { now: SEED_NOW });
      expect(filled).toHaveLength(5);
      const plans = await tx.plan.findMany({ orderBy: { sortOrder: 'asc' } });
      expect(plans.map((p) => p.code)).toEqual([...PLAN_CODES]);
      expect(plans.map((p) => p.priceMillimesMonthly)).toEqual(
        PLAN_CODES.map((code) => DEFAULT_PLAN_PRICES_MILLIMES[code]),
      );
      expect(await tx.physicalMenuTemplate.count({ where: { previewImage: null } })).toBe(4);
      expect(await tx.ramadanPeriod.count()).toBe(2);
      expect((await getPricingConfig(tx)).physicalMenu).toBeDefined();
      expect(await tx.user.count()).toBe(0);
      expect(await tx.venue.count()).toBe(0);
    });
  });

  it('never brings back or overwrites what an admin changed', async () => {
    await sandbox(prisma, async (tx) => {
      const removed = await tx.neighborhood.findFirstOrThrow();
      await tx.neighborhood.delete({ where: { id: removed.id } });
      await tx.plan.update({ where: { code: 'pro' }, data: { priceMillimesMonthly: 45_000 } });
      const { filled } = await seedReferenceData(tx, { now: SEED_NOW });
      expect(filled).toEqual([]);
      expect(await tx.neighborhood.findUnique({ where: { slug: removed.slug } })).toBeNull();
      expect(
        (await tx.plan.findUniqueOrThrow({ where: { code: 'pro' } })).priceMillimesMonthly,
      ).toBe(45_000);
    });
  });
});
