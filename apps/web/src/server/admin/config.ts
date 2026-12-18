/**
 * Plans & pricing configuration (spec §10): plan prices + limits (`Plan` rows), boost prices per
 * type and duration + caps, physical menu pricing (tile price, shipping, spare kit, size and
 * material multipliers) in `PlatformConfig.pricing`, and banner prices in `PlatformConfig.banner_pricing`.
 * Every write is zod-validated (shared schemas) and audited.
 */
import {
  DEFAULT_BANNER_PRICING,
  DEFAULT_PRICING_CONFIG,
  PLATFORM_CONFIG_KEYS,
  getBannerPricing,
  getPricingConfig,
  prisma,
  setPricingConfig,
  type BannerPricing,
  type Prisma,
} from '@ordery/db';
import {
  PHYSICAL_MENU_MATERIALS,
  PHYSICAL_MENU_SIZES,
  millimesSchema,
  planLimitsSchema,
  pricingConfigSchema,
  resolvePlanLimits,
  translationsSchema,
  type PlanCode,
  type PlanLimits,
  type PricingConfig,
} from '@ordery/shared';
import { z } from 'zod';
import type { AuditActor } from '../audit';
import { audit, diffOf } from '../audit';
import { ApiError } from '../errors';

export interface AdminPlan {
  code: PlanCode;
  name: Record<string, string | undefined>;
  priceMillimesMonthly: number;
  limits: PlanLimits;
  active: boolean;
  sortOrder: number;
  businesses: number;
}

export interface AdminConfig {
  plans: AdminPlan[];
  pricing: PricingConfig;
  bannerPricing: BannerPricing;
  defaults: { pricing: PricingConfig; bannerPricing: BannerPricing };
  known: { sizes: readonly string[]; materials: readonly string[] };
}

/** `PUT /admin/config/pricing`: the shared schema + only known sizes / materials, all present. */
export const adminPricingSchema = pricingConfigSchema.superRefine((value, ctx) => {
  const check = (record: Record<string, number>, known: readonly string[], path: string) => {
    for (const key of Object.keys(record)) {
      if (!known.includes(key)) ctx.addIssue({ code: 'custom', path: ['physicalMenu', path, key], message: 'unknown_key' });
    }
    for (const key of known) {
      if (record[key] === undefined) ctx.addIssue({ code: 'custom', path: ['physicalMenu', path, key], message: 'required' });
    }
  };
  check(value.physicalMenu.sizeMultiplierPercent, PHYSICAL_MENU_SIZES, 'sizeMultiplierPercent');
  check(value.physicalMenu.materialMultiplierPercent, PHYSICAL_MENU_MATERIALS, 'materialMultiplierPercent');
});

export const bannerPricingSchema = z.object({
  perDayMillimes: z.object({ home_top: millimesSchema, search_inline: millimesSchema }),
  governorateMultiplierPercent: z.number().int().min(100).max(1000),
});

export const adminPlanUpdateSchema = z.object({
  name: translationsSchema.optional(),
  priceMillimesMonthly: millimesSchema.optional(),
  limits: planLimitsSchema.optional(),
  active: z.boolean().optional(),
});
export type AdminPlanUpdateInput = z.infer<typeof adminPlanUpdateSchema>;

export async function adminConfig(): Promise<AdminConfig> {
  const [plans, counts, pricing, bannerPricing] = await Promise.all([
    prisma.plan.findMany({ orderBy: [{ sortOrder: 'asc' }, { priceMillimesMonthly: 'asc' }] }),
    prisma.business.groupBy({ by: ['planId'], _count: { _all: true } }),
    getPricingConfig(prisma),
    getBannerPricing(prisma),
  ]);
  return {
    plans: plans.map((p) => ({
      code: p.code as PlanCode,
      name: (p.name ?? {}) as Record<string, string | undefined>,
      priceMillimesMonthly: p.priceMillimesMonthly,
      limits: resolvePlanLimits(p.code as PlanCode, p.limits),
      active: p.active,
      sortOrder: p.sortOrder,
      businesses: counts.find((c) => c.planId === p.id)?._count._all ?? 0,
    })),
    pricing,
    bannerPricing,
    defaults: { pricing: DEFAULT_PRICING_CONFIG, bannerPricing: DEFAULT_BANNER_PRICING },
    known: { sizes: PHYSICAL_MENU_SIZES, materials: PHYSICAL_MENU_MATERIALS },
  };
}

export async function updatePlan(code: PlanCode, input: AdminPlanUpdateInput, actor: AuditActor): Promise<AdminPlan> {
  const plan = await prisma.plan.findUnique({ where: { code } });
  if (!plan) throw new ApiError('NOT_FOUND', 'Plan not found');
  if (input.active === false && code === 'free') {
    throw new ApiError('CONFLICT', 'The free plan cannot be deactivated', { details: { reason: 'free_plan' } });
  }
  if (code === 'free' && input.priceMillimesMonthly !== undefined && input.priceMillimesMonthly !== 0) {
    throw new ApiError('VALIDATION_ERROR', 'The free plan must cost 0', {
      details: { fieldErrors: { priceMillimesMonthly: ['free_plan_price'] } },
    });
  }
  const data: Prisma.PlanUpdateInput = {};
  if (input.name) data.name = input.name;
  if (input.priceMillimesMonthly !== undefined) data.priceMillimesMonthly = input.priceMillimesMonthly;
  if (input.limits) data.limits = input.limits as unknown as Prisma.InputJsonValue;
  if (input.active !== undefined) data.active = input.active;
  const before = {
    name: plan.name,
    priceMillimesMonthly: plan.priceMillimesMonthly,
    limits: resolvePlanLimits(code, plan.limits),
    active: plan.active,
  };
  const updated = await prisma.plan.update({ where: { code }, data });
  const diff = diffOf(before, { name: input.name, priceMillimesMonthly: input.priceMillimesMonthly, limits: input.limits, active: input.active });
  if (Object.keys(diff).length > 0) await audit(actor, 'plan.update', 'plan', plan.id, { code, ...diff });
  const businesses = await prisma.business.count({ where: { planId: plan.id } });
  return {
    code,
    name: (updated.name ?? {}) as Record<string, string | undefined>,
    priceMillimesMonthly: updated.priceMillimesMonthly,
    limits: resolvePlanLimits(code, updated.limits),
    active: updated.active,
    sortOrder: updated.sortOrder,
    businesses,
  };
}

export async function updatePricing(value: PricingConfig, actor: AuditActor): Promise<PricingConfig> {
  const parsed = adminPricingSchema.parse(value);
  const before = await getPricingConfig(prisma);
  const saved = await setPricingConfig(prisma, parsed);
  await audit(actor, 'config.pricing_update', 'platform_config', PLATFORM_CONFIG_KEYS.pricing, {
    boost: diffOf(before.boost as unknown as Record<string, unknown>, saved.boost as unknown as Record<string, unknown>),
    physicalMenu: diffOf(
      before.physicalMenu as unknown as Record<string, unknown>,
      saved.physicalMenu as unknown as Record<string, unknown>,
    ),
  });
  return saved;
}

export async function updateBannerPricing(value: BannerPricing, actor: AuditActor): Promise<BannerPricing> {
  const parsed = bannerPricingSchema.parse(value);
  const before = await getBannerPricing(prisma);
  await prisma.platformConfig.upsert({
    where: { key: PLATFORM_CONFIG_KEYS.bannerPricing },
    create: { key: PLATFORM_CONFIG_KEYS.bannerPricing, value: parsed },
    update: { value: parsed },
  });
  await audit(actor, 'config.banner_pricing_update', 'platform_config', PLATFORM_CONFIG_KEYS.bannerPricing, {
    from: before,
    to: parsed,
  });
  return parsed;
}

