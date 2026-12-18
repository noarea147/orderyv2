/**
 * Plan limits and features, enforced server-side through ONE helper (spec §6.10):
 * `assertPlanLimit()` for countable resources, `assertPlanFeature()` for on/off features.
 * Limits come from the `Plan` row of the business (admin-editable), read defensively with
 * `resolvePlanLimits` of `@ordery/shared`.
 */
import { prisma, type Prisma } from '@ordery/db';
import {
  checkPlanFeature,
  checkPlanLimit,
  resolvePlanLimits,
  type PlanCode,
  type PlanFeature,
  type PlanLimits,
  type PlanResource,
} from '@ordery/shared';
import { ApiError } from './errors';

type Db = Prisma.TransactionClient | typeof prisma;

export interface BusinessPlan {
  businessId: string;
  code: PlanCode;
  limits: PlanLimits;
  priceMillimesMonthly: number;
}

/** Plan of a business (404 when the business does not exist). */
export async function getBusinessPlan(businessId: string, db: Db = prisma): Promise<BusinessPlan> {
  const business = await db.business.findUnique({
    where: { id: businessId },
    select: { id: true, plan: { select: { code: true, limits: true, priceMillimesMonthly: true } } },
  });
  if (!business) throw new ApiError('NOT_FOUND', 'Business not found');
  return {
    businessId: business.id,
    code: business.plan.code,
    limits: resolvePlanLimits(business.plan.code, business.plan.limits),
    priceMillimesMonthly: business.plan.priceMillimesMonthly,
  };
}

/** Plan of the business that owns a venue. */
export async function getVenuePlan(venueId: string, db: Db = prisma): Promise<BusinessPlan> {
  const venue = await db.venue.findUnique({ where: { id: venueId }, select: { businessId: true } });
  if (!venue) throw new ApiError('NOT_FOUND', 'Venue not found');
  return getBusinessPlan(venue.businessId, db);
}

export interface PlanLimitOptions {
  /** Required for the per-venue resources (`menus`, `items`, `staff`). */
  venueId?: string;
  /** How many are being added (default 1), e.g. the row count of a CSV import. */
  adding?: number;
  /** Run inside a transaction so the count and the insert are consistent. */
  db?: Db;
}

/** How many of `resource` exist today (venues per business; menus / items / staff per venue). */
export async function countPlanResource(
  businessId: string,
  resource: PlanResource,
  venueId: string | undefined,
  db: Db = prisma,
): Promise<number> {
  if (resource === 'venues') return db.venue.count({ where: { businessId } });
  if (!venueId) throw new Error(`assertPlanLimit('${resource}') needs options.venueId`);
  switch (resource) {
    case 'menus':
      return db.menu.count({ where: { venueId } });
    case 'items':
      return db.menuItem.count({ where: { section: { menu: { venueId } } } });
    case 'staff': {
      // Pending invitations hold a seat, otherwise the limit could be bypassed by inviting in bulk.
      const [members, pending] = await Promise.all([
        db.venueStaff.count({ where: { venueId } }),
        db.staffInvite.count({
          where: { venueId, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
        }),
      ]);
      return members + pending;
    }
  }
}

/**
 * Throws `ApiError('PLAN_LIMIT')` (HTTP 402) when adding `options.adding` more of `resource`
 * would exceed the plan of the business. Returns the remaining quota (`null` = unlimited).
 *
 *   await assertPlanLimit(venue.businessId, 'items', { venueId: venue.id, adding: rows.length });
 *   await assertPlanLimit(businessId, 'venues');
 */
export async function assertPlanLimit(
  businessId: string,
  resource: PlanResource,
  options: PlanLimitOptions = {},
): Promise<{ remaining: number | null; plan: BusinessPlan }> {
  const db = options.db ?? prisma;
  const plan = await getBusinessPlan(businessId, db);
  const current = await countPlanResource(businessId, resource, options.venueId, db);
  const check = checkPlanLimit(plan.limits, resource, current, options.adding ?? 1);
  if (!check.ok) {
    throw new ApiError('PLAN_LIMIT', check.message, {
      details: { resource, limit: check.limit, current: check.current, plan: plan.code },
    });
  }
  return { remaining: check.remaining, plan };
}

/**
 * Throws `ApiError('PLAN_FEATURE')` (HTTP 402) when the plan of the business lacks `feature`
 * (`ordering`, `events`, `staff`, `csvExport`, …).
 */
export async function assertPlanFeature(
  businessId: string,
  feature: PlanFeature,
  db: Db = prisma,
): Promise<BusinessPlan> {
  const plan = await getBusinessPlan(businessId, db);
  const check = checkPlanFeature(plan.limits, feature);
  if (!check.ok) {
    throw new ApiError('PLAN_FEATURE', check.message, { details: { feature, plan: plan.code } });
  }
  return plan;
}
