/**
 * Plans: default limits, feature flags and a pure limit checker.
 * Real values live in the `Plan` table (seeded from these defaults, editable by the admin);
 * the server-side `assertPlanLimit()` loads the plan row and delegates to `checkPlanLimit`.
 */
import type { PlanCode } from './constants/domain';
import type { Millimes } from './money';

/** Countable resources capped by a plan. `null` limit = unlimited. */
export type PlanResource = 'venues' | 'menus' | 'items' | 'staff';

export type PlanFeature =
  /** QR / app ordering and the order board. */
  | 'ordering'
  | 'events'
  | 'staff'
  | 'csvExport'
  /** "Powered by Ordery" removed from the QR menu. */
  | 'noBranding'
  /** Wins ranking ties. */
  | 'priorityListing'
  | 'boosts'
  | 'banners';

export interface PlanLimits {
  /** Max venues per business. */
  venues: number | null;
  /** Max menus per venue. */
  menus: number | null;
  /** Max menu items per venue. */
  items: number | null;
  /** Max staff accounts per venue. */
  staff: number | null;
  /** How far back analytics can be queried. */
  analyticsDays: number;
  features: Record<PlanFeature, boolean>;
  /** Free `featured_home` boost days granted each month (0 = none). */
  monthlyFreeFeaturedBoostDays: number;
  /** Discount on physical menu orders, in percent. */
  physicalMenuDiscountPercent: number;
  /** 0 = free, 1 = pro, 2 = premium. Used as the ranking tiebreak. */
  priority: number;
}

export const DEFAULT_PLAN_LIMITS: Record<PlanCode, PlanLimits> = {
  free: {
    venues: 1,
    menus: 1,
    items: 60,
    staff: 0,
    analyticsDays: 7,
    features: {
      ordering: false,
      events: false,
      staff: false,
      csvExport: false,
      noBranding: false,
      priorityListing: false,
      boosts: true,
      banners: true,
    },
    monthlyFreeFeaturedBoostDays: 0,
    physicalMenuDiscountPercent: 0,
    priority: 0,
  },
  pro: {
    venues: 3,
    menus: null,
    items: null,
    staff: 10,
    analyticsDays: 90,
    features: {
      ordering: true,
      events: true,
      staff: true,
      csvExport: false,
      noBranding: true,
      priorityListing: true,
      boosts: true,
      banners: true,
    },
    monthlyFreeFeaturedBoostDays: 0,
    physicalMenuDiscountPercent: 0,
    priority: 1,
  },
  premium: {
    venues: null,
    menus: null,
    items: null,
    staff: null,
    analyticsDays: 90,
    features: {
      ordering: true,
      events: true,
      staff: true,
      csvExport: true,
      noBranding: true,
      priorityListing: true,
      boosts: true,
      banners: true,
    },
    monthlyFreeFeaturedBoostDays: 7,
    physicalMenuDiscountPercent: 10,
    priority: 2,
  },
};

/** Seed defaults (admin-editable; never hardcode these in UI — read the `Plan` rows). */
export const DEFAULT_PLAN_PRICES_MILLIMES: Record<PlanCode, Millimes> = {
  free: 0,
  pro: 39_000,
  premium: 89_000,
};

export interface PlanLimitOk {
  ok: true;
  /** Remaining capacity after the operation (null = unlimited). */
  remaining: number | null;
}

export interface PlanLimitExceeded {
  ok: false;
  code: 'PLAN_LIMIT';
  resource: PlanResource;
  limit: number;
  current: number;
  message: string;
}

export interface PlanFeatureDenied {
  ok: false;
  code: 'PLAN_FEATURE';
  feature: PlanFeature;
  message: string;
}

export type PlanLimitResult = PlanLimitOk | PlanLimitExceeded;
export type PlanFeatureResult = { ok: true } | PlanFeatureDenied;

/**
 * Can `adding` more `resource` be created given `currentCount` existing ones?
 * `checkPlanLimit(limits, 'items', 60)` on the free plan → `{ ok: false, code: 'PLAN_LIMIT', limit: 60, … }`.
 */
export function checkPlanLimit(
  limits: PlanLimits,
  resource: PlanResource,
  currentCount: number,
  adding = 1,
): PlanLimitResult {
  const limit = limits[resource];
  if (limit === null) return { ok: true, remaining: null };
  if (currentCount + adding > limit) {
    return {
      ok: false,
      code: 'PLAN_LIMIT',
      resource,
      limit,
      current: currentCount,
      message: `Plan limit reached: ${resource} (${currentCount}/${limit})`,
    };
  }
  return { ok: true, remaining: limit - currentCount - adding };
}

export function hasFeature(limits: PlanLimits, feature: PlanFeature): boolean {
  return limits.features[feature] === true;
}

export function checkPlanFeature(limits: PlanLimits, feature: PlanFeature): PlanFeatureResult {
  if (hasFeature(limits, feature)) return { ok: true };
  return {
    ok: false,
    code: 'PLAN_FEATURE',
    feature,
    message: `Your plan does not include: ${feature}`,
  };
}

/** Clamps a requested analytics period to what the plan allows. */
export function clampAnalyticsDays(limits: PlanLimits, requestedDays: number): number {
  return Math.max(1, Math.min(requestedDays, limits.analyticsDays));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function numOrNull(value: unknown, fallback: number | null): number | null {
  if (value === null) return null;
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : fallback;
}

/**
 * Reads the `Plan.limits` JSON column defensively: unknown / missing keys fall back to the
 * defaults of `code`, so an admin edit can never crash limit checks.
 */
export function resolvePlanLimits(code: PlanCode, json: unknown): PlanLimits {
  const base = DEFAULT_PLAN_LIMITS[code];
  if (!isRecord(json)) return base;
  const featuresJson = isRecord(json.features) ? json.features : {};
  const features = { ...base.features };
  for (const key of Object.keys(features) as PlanFeature[]) {
    const v = featuresJson[key];
    if (typeof v === 'boolean') features[key] = v;
  }
  return {
    venues: numOrNull(json.venues, base.venues),
    menus: numOrNull(json.menus, base.menus),
    items: numOrNull(json.items, base.items),
    staff: numOrNull(json.staff, base.staff),
    analyticsDays: numOrNull(json.analyticsDays, base.analyticsDays) ?? base.analyticsDays,
    features,
    monthlyFreeFeaturedBoostDays:
      numOrNull(json.monthlyFreeFeaturedBoostDays, base.monthlyFreeFeaturedBoostDays) ?? 0,
    physicalMenuDiscountPercent:
      numOrNull(json.physicalMenuDiscountPercent, base.physicalMenuDiscountPercent) ?? 0,
    priority: numOrNull(json.priority, base.priority) ?? base.priority,
  };
}
