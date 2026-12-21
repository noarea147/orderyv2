/**
 * Plans & billing (spec §6.10). Plans and prices come from the `Plan` table (admin-editable),
 * never from the UI. One `Subscription` row per business; `Business.planId` is the denormalized
 * current plan read by `assertPlanLimit()` / `assertPlanFeature()`.
 *
 * - Upgrade (more expensive plan): paid now through Konnect, prorated (the unused part of the
 *   current paid period is credited); the payment hook switches the plan and starts a new
 *   monthly period.
 * - Downgrade / cancellation: refused while usage exceeds the target limits (the owner sees what
 *   to remove), otherwise scheduled for the end of the period (`pendingPlanCode`), applied by the
 *   daily job. Cancelling = scheduling `free`. A cheaper PAID plan is never free: after the switch
 *   its first month is due (`past_due`, same grace as a renewal), and when no paid period is
 *   running the switch itself goes through a payment.
 * - Renewal: at period end a paid plan becomes `past_due`; the owner pays the renewal from the
 *   billing page. After a 7-day grace period the business falls back to `free`.
 */
import { prisma, Prisma, readTranslations, type Plan, type PlanCode } from '@ordery/db';
import { resolvePlanLimits, type PlanLimits, type Translations } from '@ordery/shared';
import { audit } from '../audit';
import type { AuthContext } from '../auth/context';
import { ApiError } from '../errors';
import { log } from '../logger';
import { createPayment, toPaymentDto } from '../payments';
import { requireBusinessAccess } from '../rbac';
import { freeMonthlyBoostState } from '../boosts/service';
import { notifyOwner } from './notify';

const DAY_MS = 86_400_000;
export const GRACE_DAYS = 7;
/** Free plans have no billing period: their "period" is pushed far away. */
const FREE_PERIOD_DAYS = 3650;

/** Adds one calendar month (31 Jan → 28/29 Feb). */
export function addMonth(date: Date): Date {
  const r = new Date(date.getTime());
  const day = r.getUTCDate();
  r.setUTCMonth(r.getUTCMonth() + 1);
  if (r.getUTCDate() !== day) r.setUTCDate(0);
  return r;
}

/** The business the caller manages: `businessId` when given, else the first one they own. */
export async function resolveBusiness(auth: AuthContext, businessId: string | undefined, action: 'subscription:read' | 'subscription:manage' | 'billing:manage') {
  if (businessId) return requireBusinessAccess(auth, businessId, action);
  const owned = auth.memberships.businesses[0];
  if (!owned) throw new ApiError('NOT_FOUND', 'Business not found');
  return requireBusinessAccess(auth, owned.id, action);
}

export interface PlanView {
  code: PlanCode;
  name: Translations;
  priceMillimesMonthly: number;
  limits: PlanLimits;
}

export function toPlanView(plan: Pick<Plan, 'code' | 'name' | 'priceMillimesMonthly' | 'limits'>): PlanView {
  return {
    code: plan.code,
    name: readTranslations(plan.name),
    priceMillimesMonthly: plan.priceMillimesMonthly,
    limits: resolvePlanLimits(plan.code, plan.limits),
  };
}

export async function listPlans(): Promise<PlanView[]> {
  const plans = await prisma.plan.findMany({ where: { active: true }, orderBy: [{ sortOrder: 'asc' }, { priceMillimesMonthly: 'asc' }] });
  return plans.map(toPlanView);
}

export interface VenueUsage {
  venueId: string;
  name: string;
  menus: number;
  items: number;
  staff: number;
  acceptsOrders: boolean;
  publishedEvents: number;
}

export interface Usage {
  venues: number;
  perVenue: VenueUsage[];
}

export async function businessUsage(businessId: string, now: Date): Promise<Usage> {
  const venues = await prisma.venue.findMany({
    where: { businessId },
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      name: true,
      acceptOrders: true,
      _count: { select: { menus: true, staff: true } },
    },
  });
  const ids = venues.map((v) => v.id);
  const [items, invites, events] = await Promise.all([
    ids.length
      ? prisma.$queryRaw<{ venueId: string; c: bigint }[]>`
          SELECT m."venueId", count(*) AS c FROM "MenuItem" i
          JOIN "MenuSection" s ON s."id" = i."sectionId" JOIN "Menu" m ON m."id" = s."menuId"
          WHERE m."venueId" IN (${Prisma.join(ids)}) GROUP BY m."venueId"`
      : Promise.resolve([]),
    prisma.staffInvite.groupBy({
      by: ['venueId'],
      where: { venueId: { in: ids }, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
      _count: { _all: true },
    }),
    prisma.event.groupBy({
      by: ['venueId'],
      where: { venueId: { in: ids }, status: 'published', endsAt: { gt: now } },
      _count: { _all: true },
    }),
  ]);
  const itemMap = new Map(items.map((r) => [r.venueId, Number(r.c)]));
  const inviteMap = new Map(invites.map((r) => [r.venueId, r._count._all]));
  const eventMap = new Map(events.map((r) => [r.venueId, r._count._all]));
  return {
    venues: venues.length,
    perVenue: venues.map((v) => ({
      venueId: v.id,
      name: v.name,
      menus: v._count.menus,
      items: itemMap.get(v.id) ?? 0,
      staff: v._count.staff + (inviteMap.get(v.id) ?? 0),
      acceptsOrders: v.acceptOrders,
      publishedEvents: eventMap.get(v.id) ?? 0,
    })),
  };
}


export interface DowngradeIssue {
  /** Blocking: the owner must remove things first. Warning: a feature switches off. */
  severity: 'blocker' | 'warning';
  resource: 'venues' | 'menus' | 'items' | 'staff' | 'ordering' | 'events';
  venueId?: string;
  venueName?: string;
  limit?: number;
  current?: number;
}

/** What prevents (or changes) moving to `target` given today's usage. */
export function downgradeIssues(usage: Usage, target: PlanLimits): DowngradeIssue[] {
  const issues: DowngradeIssue[] = [];
  if (target.venues !== null && usage.venues > target.venues) {
    issues.push({ severity: 'blocker', resource: 'venues', limit: target.venues, current: usage.venues });
  }
  for (const v of usage.perVenue) {
    for (const resource of ['menus', 'items', 'staff'] as const) {
      const limit = target[resource];
      if (limit !== null && v[resource] > limit) {
        issues.push({ severity: 'blocker', resource, venueId: v.venueId, venueName: v.name, limit, current: v[resource] });
      }
    }
    if (!target.features.ordering && v.acceptsOrders) {
      issues.push({ severity: 'warning', resource: 'ordering', venueId: v.venueId, venueName: v.name });
    }
    if (!target.features.events && v.publishedEvents > 0) {
      issues.push({ severity: 'warning', resource: 'events', venueId: v.venueId, venueName: v.name, current: v.publishedEvents });
    }
  }
  return issues;
}

/**
 * Credit for the unused paid time of the current plan (prorated, integer millimes). After an early
 * renewal the stored period starts in the future, so the time left can exceed one period: the rest
 * of the old month is paid too and counts. Callers cap the credit at the target price.
 */
export function prorationCredit(
  sub: { status: string; currentPeriodStart: Date; currentPeriodEnd: Date } | null,
  currentPriceMillimes: number,
  now: Date,
): number {
  if (!sub || sub.status !== 'active' || currentPriceMillimes <= 0) return 0;
  const total = sub.currentPeriodEnd.getTime() - sub.currentPeriodStart.getTime();
  const left = sub.currentPeriodEnd.getTime() - now.getTime();
  if (total <= 0 || left <= 0) return 0;
  return Math.floor((currentPriceMillimes * left) / total);
}

/** Is a period the business paid for still running? */
function paidPeriodRunning(
  sub: { status: string; currentPeriodEnd: Date } | null,
  currentPriceMillimes: number,
  now: Date,
): boolean {
  return !!sub && sub.status === 'active' && currentPriceMillimes > 0 && sub.currentPeriodEnd.getTime() > now.getTime();
}

async function loadBusiness(businessId: string) {
  const business = await prisma.business.findUnique({
    where: { id: businessId },
    include: { plan: true, subscription: true },
  });
  if (!business) throw new ApiError('NOT_FOUND', 'Business not found');
  return business;
}

export interface PlanOption extends PlanView {
  direction: 'current' | 'upgrade' | 'downgrade';
  /** Charged now: an upgrade (after the credit), or a cheaper paid plan when no paid period runs. */
  amountDueMillimes: number | null;
  creditMillimes: number;
  issues: DowngradeIssue[];
  canSwitch: boolean;
}

export interface BillingOverview {
  business: { id: string; displayName: string; legalName: string };
  plan: PlanView;
  subscription: {
    status: string;
    currentPeriodStart: string;
    currentPeriodEnd: string;
    cancelAtPeriodEnd: boolean;
    adminTrial: boolean;
    pendingPlanCode: PlanCode | null;
    /** Paid plan: the renewal can be paid now (past due, or within 7 days of the end). */
    renewalDue: boolean;
    graceEndsAt: string | null;
  } | null;
  usage: Usage;
  plans: PlanOption[];
  freeMonthlyBoost: { days: number; available: boolean };
  /** A plan payment started but not finished. */
  pendingPayment: { paymentId: string; plan: string; amountMillimes: number } | null;
}

export async function billingOverview(businessId: string, now: Date): Promise<BillingOverview> {
  const [business, plans, usage, perk] = await Promise.all([
    loadBusiness(businessId),
    listPlans(),
    businessUsage(businessId, now),
    freeMonthlyBoostState(businessId, now),
  ]);
  const current = toPlanView(business.plan);
  const sub = business.subscription;
  const credit = prorationCredit(sub, current.priceMillimesMonthly, now);
  const options: PlanOption[] = plans.map((p) => {
    if (p.code === current.code) {
      return { ...p, direction: 'current', amountDueMillimes: null, creditMillimes: 0, issues: [], canSwitch: false };
    }
    if (p.priceMillimesMonthly > current.priceMillimesMonthly) {
      return {
        ...p,
        direction: 'upgrade',
        amountDueMillimes: Math.max(0, p.priceMillimesMonthly - credit),
        creditMillimes: Math.min(credit, p.priceMillimesMonthly),
        issues: [],
        canSwitch: true,
      };
    }
    const issues = downgradeIssues(usage, p.limits);
    return {
      ...p,
      direction: 'downgrade',
      amountDueMillimes:
        p.priceMillimesMonthly > 0 && !paidPeriodRunning(sub, current.priceMillimesMonthly, now) ? p.priceMillimesMonthly : null,
      creditMillimes: 0,
      issues,
      canSwitch: !issues.some((i) => i.severity === 'blocker'),
    };
  });
  const pending = await prisma.payment.findFirst({
    where: { businessId, purpose: 'subscription', status: 'pending', createdAt: { gt: new Date(now.getTime() - DAY_MS) } },
    orderBy: { createdAt: 'desc' },
  });
  const pendingMeta = (pending?.meta ?? {}) as Record<string, unknown>;
  const paid = current.priceMillimesMonthly > 0;
  const renewalDue =
    !!sub &&
    paid &&
    !sub.pendingPlanCode &&
    (sub.status === 'past_due' || sub.currentPeriodEnd.getTime() - now.getTime() <= GRACE_DAYS * DAY_MS);
  return {
    business: { id: business.id, displayName: business.displayName, legalName: business.legalName },
    plan: current,
    subscription: sub
      ? {
          status: sub.status,
          currentPeriodStart: sub.currentPeriodStart.toISOString(),
          currentPeriodEnd: sub.currentPeriodEnd.toISOString(),
          cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
          adminTrial: sub.adminTrial,
          pendingPlanCode: sub.pendingPlanCode,
          renewalDue,
          graceEndsAt: sub.status === 'past_due' ? new Date(sub.currentPeriodEnd.getTime() + GRACE_DAYS * DAY_MS).toISOString() : null,
        }
      : null,
    usage,
    plans: sub?.adminTrial ? options.map(p => ({ ...p, canSwitch: false })) : options,
    freeMonthlyBoost: { days: perk.days, available: perk.available },
    pendingPayment: pending
      ? { paymentId: pending.id, plan: String(pendingMeta.plan ?? ''), amountMillimes: pending.amountMillimes }
      : null,
  };
}

export type ChangePlanResult =
  | { action: 'payment'; payment: ReturnType<typeof toPaymentDto>; amountMillimes: number; creditMillimes: number }
  | { action: 'switched'; plan: PlanCode }
  | { action: 'scheduled'; plan: PlanCode; effectiveAt: string }
  | { action: 'resumed'; plan: PlanCode };

/** Puts the business on `plan` for a new period (paid plans: one month, already paid for). */
async function applyPlan(
  tx: Prisma.TransactionClient,
  businessId: string,
  plan: Plan,
  periodStart: Date,
): Promise<void> {
  const periodEnd = plan.priceMillimesMonthly > 0 ? addMonth(periodStart) : new Date(periodStart.getTime() + FREE_PERIOD_DAYS * DAY_MS);
  await tx.business.update({ where: { id: businessId }, data: { planId: plan.id } });
  await tx.subscription.upsert({
    where: { businessId },
    create: {
      businessId,
      planId: plan.id,
      status: 'active',
      currentPeriodStart: periodStart,
      currentPeriodEnd: periodEnd,
    },
    update: {
      planId: plan.id,
      status: 'active',
      currentPeriodStart: periodStart,
      currentPeriodEnd: periodEnd,
      cancelAtPeriodEnd: false,
      adminTrial: false,
      pendingPlanCode: null,
    },
  });
}

/** Ordering / events switch off with a plan that lacks them (data is kept). */
async function enforceFeatures(tx: Prisma.TransactionClient, businessId: string, limits: PlanLimits): Promise<void> {
  if (!limits.features.ordering) {
    await tx.venue.updateMany({ where: { businessId, acceptOrders: true }, data: { acceptOrders: false } });
  }
}

/** Complimentary access is never renewable or credited as a paid period. */
export async function setAdminTrial(businessId: string, enabled: boolean, auth: AuthContext, now: Date) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Business" WHERE id = ${businessId} FOR UPDATE`;
    const business = await tx.business.findUnique({
      where: { id: businessId }, include: { plan: true, subscription: true },
    });
    if (!business) throw new ApiError('NOT_FOUND');
    const sub = business.subscription;
    const eligible = enabled
      ? business.plan.code === 'free' && !sub?.pendingPlanCode && !sub?.adminTrial
      : business.plan.code === 'premium' && sub?.adminTrial;
    if (!eligible || (sub && sub.planId !== business.planId) || await tx.payment.findFirst({
      where: { businessId, purpose: 'subscription', status: 'pending', createdAt: { gt: new Date(now.getTime() - DAY_MS) } },
    })) throw new ApiError('CONFLICT', 'Subscription cannot be replaced.');
    const code = enabled ? 'premium' : 'free';
    const plan = await tx.plan.findFirstOrThrow({ where: { code, active: true } });
    await applyPlan(tx, businessId, plan, now);
    if (enabled) {
      await tx.subscription.update({ where: { businessId }, data: {
        adminTrial: true, currentPeriodEnd: addMonth(now), pendingPlanCode: 'free', cancelAtPeriodEnd: true,
      } });
    } else {
      await enforceFeatures(tx, businessId, resolvePlanLimits('free', plan.limits));
    }
    await audit(auth, 'admin.business.trial', 'business', businessId, { enabled }, tx);
    return { code, expiresAt: enabled ? addMonth(now) : null };
  });
}

/** Upgrade, downgrade, cancellation (target `free`) or resume (target = current plan). */
export async function changePlan(
  businessId: string,
  target: PlanCode,
  auth: AuthContext,
  now: Date,
): Promise<ChangePlanResult> {
  const business = await loadBusiness(businessId);
  const plan = await prisma.plan.findFirst({ where: { code: target, active: true } });
  if (!plan) throw new ApiError('NOT_FOUND', 'Plan not found');
  const sub = business.subscription;
  const current = business.plan;

  if (sub?.adminTrial) throw new ApiError('CONFLICT', 'A complimentary month is active.');
  if (plan.id === current.id) {
    if (sub?.pendingPlanCode) {
      await prisma.subscription.update({ where: { businessId }, data: { pendingPlanCode: null, cancelAtPeriodEnd: false } });
      await audit(auth, 'subscription.resume', 'business', businessId, { plan: target });
      return { action: 'resumed', plan: target };
    }
    throw new ApiError('CONFLICT', 'This is already your plan', { details: { reason: 'same_plan' } });
  }

  if (plan.priceMillimesMonthly > current.priceMillimesMonthly) {
    const credit = Math.min(prorationCredit(sub, current.priceMillimesMonthly, now), plan.priceMillimesMonthly);
    const amount = plan.priceMillimesMonthly - credit;
    if (amount <= 0) {
      await prisma.$transaction((tx) => applyPlan(tx, businessId, plan, now));
      await audit(auth, 'subscription.upgrade', 'business', businessId, { from: current.code, to: target, amountMillimes: 0 });
      return { action: 'switched', plan: target };
    }
    const payment = await createPayment({
      purpose: 'subscription',
      refId: businessId,
      amountMillimes: amount,
      provider: 'konnect',
      userId: auth.user?.id ?? null,
      businessId,
      meta: { kind: 'upgrade', plan: target, from: current.code, creditMillimes: credit },
    });
    await audit(auth, 'subscription.checkout', 'business', businessId, { to: target, amountMillimes: amount, creditMillimes: credit });
    return { action: 'payment', payment: toPaymentDto(payment), amountMillimes: amount, creditMillimes: credit };
  }

  // Downgrade or cancellation: check the target limits first.
  const usage = await businessUsage(businessId, now);
  const issues = downgradeIssues(usage, resolvePlanLimits(plan.code, plan.limits));
  const blockers = issues.filter((i) => i.severity === 'blocker');
  if (blockers.length > 0) {
    throw new ApiError('PLAN_LIMIT', 'Remove what exceeds the new plan first', {
      details: { plan: target, issues: blockers },
    });
  }
  if (!sub || !paidPeriodRunning(sub, current.priceMillimesMonthly, now)) {
    if (plan.priceMillimesMonthly > 0) {
      // Nothing paid is left to run out (past due): the cheaper plan starts when it is paid.
      const payment = await createPayment({
        purpose: 'subscription',
        refId: businessId,
        amountMillimes: plan.priceMillimesMonthly,
        provider: 'konnect',
        userId: auth.user?.id ?? null,
        businessId,
        meta: { kind: 'change', plan: target, from: current.code },
      });
      await audit(auth, 'subscription.checkout', 'business', businessId, { to: target, amountMillimes: plan.priceMillimesMonthly });
      return { action: 'payment', payment: toPaymentDto(payment), amountMillimes: plan.priceMillimesMonthly, creditMillimes: 0 };
    }
    await prisma.$transaction(async (tx) => {
      await applyPlan(tx, businessId, plan, now);
      await enforceFeatures(tx, businessId, resolvePlanLimits(plan.code, plan.limits));
    });
    await audit(auth, 'subscription.downgrade', 'business', businessId, { from: current.code, to: target, immediate: true });
    return { action: 'switched', plan: target };
  }
  await prisma.subscription.update({
    where: { businessId },
    data: { pendingPlanCode: target, cancelAtPeriodEnd: target === 'free' },
  });
  await audit(auth, target === 'free' ? 'subscription.cancel' : 'subscription.downgrade', 'business', businessId, {
    from: current.code,
    to: target,
    effectiveAt: sub.currentPeriodEnd.toISOString(),
  });
  return { action: 'scheduled', plan: target, effectiveAt: sub.currentPeriodEnd.toISOString() };
}

/** Renewal payment of the current paid plan (past due, or early within the last 7 days). */
export async function renewSubscription(businessId: string, auth: AuthContext, now: Date) {
  const business = await loadBusiness(businessId);
  const sub = business.subscription;
  if (business.plan.priceMillimesMonthly <= 0 || !sub) {
    throw new ApiError('CONFLICT', 'Nothing to renew', { details: { reason: 'free_plan' } });
  }
  const due = sub.status === 'past_due' || sub.currentPeriodEnd.getTime() - now.getTime() <= GRACE_DAYS * DAY_MS;
  if (!due || sub.pendingPlanCode) {
    throw new ApiError('CONFLICT', 'The renewal is not due yet', { details: { reason: 'not_due' } });
  }
  const payment = await createPayment({
    purpose: 'subscription',
    refId: businessId,
    amountMillimes: business.plan.priceMillimesMonthly,
    provider: 'konnect',
    userId: auth.user?.id ?? null,
    businessId,
    meta: { kind: 'renewal', plan: business.plan.code },
  });
  return toPaymentDto(payment);
}

/**
 * Payment hook (`subscription`): applies the plan of `payment.meta`. Idempotent: a payment is
 * fulfilled once (marker in the audit log), so `retryFulfilment()` never extends twice.
 */
export async function fulfilSubscriptionPayment(payment: {
  id: string;
  refId: string;
  meta: Prisma.JsonValue;
  paidAt: Date | null;
}, fallbackNow: Date): Promise<void> {
  const done = await prisma.auditLog.findFirst({ where: { action: 'subscription.fulfilled', entityId: payment.id } });
  if (done) return;
  const meta = (payment.meta ?? {}) as Record<string, unknown>;
  const code = typeof meta.plan === 'string' ? (meta.plan as PlanCode) : null;
  const plan = code ? await prisma.plan.findUnique({ where: { code } }) : null;
  if (!plan) {
    log().error({ paymentId: payment.id }, 'subscription payment without a valid plan');
    return;
  }
  const paidAt = payment.paidAt ?? fallbackNow;
  const businessId = payment.refId;
  const sub = await prisma.subscription.findUnique({ where: { businessId } });
  // A renewal paid before the end continues the period; otherwise a new period starts now.
  const start =
    meta.kind === 'renewal' && sub && sub.planId === plan.id && sub.status === 'active' && sub.currentPeriodEnd.getTime() > paidAt.getTime()
      ? sub.currentPeriodEnd
      : paidAt;
  await prisma.$transaction(async (tx) => {
    await applyPlan(tx, businessId, plan, start);
    await enforceFeatures(tx, businessId, resolvePlanLimits(plan.code, plan.limits));
    await tx.auditLog.create({
      data: {
        actorLabel: 'payments',
        action: 'subscription.fulfilled',
        entity: 'payment',
        entityId: payment.id,
        diff: { businessId, plan: plan.code, kind: String(meta.kind ?? 'upgrade'), periodStart: start.toISOString() } as Prisma.InputJsonValue,
        createdAt: fallbackNow,
      },
    });
  });
  await notifyOwner({
    businessId,
    type: 'system',
    key: meta.kind === 'renewal' ? 'planRenewed' : 'planUpgraded',
    params: { plan: pickPlanName(plan) },
    url: '/dashboard/billing',
    email: true,
  });
}

function pickPlanName(plan: Pick<Plan, 'name' | 'code'>): string {
  const name = readTranslations(plan.name);
  return name.fr || plan.code;
}

/**
 * Daily job: applies scheduled downgrades at period end, marks unpaid paid plans `past_due`,
 * falls back to `free` after the grace period and rolls free periods forward.
 */
export async function runSubscriptionRenewals(now: Date): Promise<{ switched: number; pastDue: number; expired: number }> {
  const due = await prisma.subscription.findMany({
    where: {
      OR: [
        { currentPeriodEnd: { lte: now }, status: 'active' },
        { status: 'past_due', currentPeriodEnd: { lte: new Date(now.getTime() - GRACE_DAYS * DAY_MS) } },
      ],
    },
    include: { plan: true },
  });
  const free = await prisma.plan.findUnique({ where: { code: 'free' } });
  let switched = 0;
  let pastDue = 0;
  let expired = 0;
  for (const sub of due) {
    try {
      if (sub.status === 'past_due') {
        if (!free) continue;
        await prisma.$transaction(async (tx) => {
          await applyPlan(tx, sub.businessId, free, now);
          await enforceFeatures(tx, sub.businessId, resolvePlanLimits('free', free.limits));
        });
        expired += 1;
        await notifyOwner({ businessId: sub.businessId, type: 'system', key: 'planExpired', params: { plan: pickPlanName(sub.plan) }, url: '/dashboard/billing', email: true });
        continue;
      }
      if (sub.pendingPlanCode) {
        const target = await prisma.plan.findUnique({ where: { code: sub.pendingPlanCode } });
        if (!target) continue;
        const unpaid = target.priceMillimesMonthly > 0;
        const applied = await prisma.$transaction(async (tx) => {
          if (sub.adminTrial) {
            await tx.$queryRaw`SELECT id FROM "Business" WHERE id = ${sub.businessId} FOR UPDATE`;
            if (!await tx.subscription.findFirst({ where: {
              id: sub.id, adminTrial: true, currentPeriodEnd: sub.currentPeriodEnd, pendingPlanCode: 'free',
            } })) return false;
          }
          if (unpaid) {
            // The old period is over and nobody paid the new plan yet: it starts past due, and the
            // renewal payment opens its first month (or the grace period ends on `free`).
            await tx.business.update({ where: { id: sub.businessId }, data: { planId: target.id } });
            await tx.subscription.update({
              where: { id: sub.id },
              data: { planId: target.id, status: 'past_due', cancelAtPeriodEnd: false, pendingPlanCode: null },
            });
          } else {
            await applyPlan(tx, sub.businessId, target, sub.currentPeriodEnd);
          }
          await enforceFeatures(tx, sub.businessId, resolvePlanLimits(target.code, target.limits));
          return true;
        });
        if (!applied) continue;
        switched += 1;
        if (unpaid) {
          pastDue += 1;
          await notifyOwner({ businessId: sub.businessId, type: 'system', key: 'planPastDue', params: { plan: pickPlanName(target), days: GRACE_DAYS }, url: '/dashboard/billing', email: true, push: true });
          continue;
        }
        await notifyOwner({ businessId: sub.businessId, type: 'system', key: 'planChanged', params: { plan: pickPlanName(target) }, url: '/dashboard/billing', email: true });
        continue;
      }
      if (sub.plan.priceMillimesMonthly <= 0) {
        await prisma.subscription.update({
          where: { id: sub.id },
          data: { currentPeriodStart: now, currentPeriodEnd: new Date(now.getTime() + FREE_PERIOD_DAYS * DAY_MS) },
        });
        continue;
      }
      await prisma.subscription.update({ where: { id: sub.id }, data: { status: 'past_due' } });
      pastDue += 1;
      await notifyOwner({ businessId: sub.businessId, type: 'system', key: 'planPastDue', params: { plan: pickPlanName(sub.plan), days: GRACE_DAYS }, url: '/dashboard/billing', email: true, push: true });
    } catch (err) {
      log().error({ err, subscriptionId: sub.id }, 'subscription renewal failed');
    }
  }
  return { switched, pastDue, expired };
}

export interface InvoiceView {
  id: string;
  number: string;
  purpose: string;
  refId: string;
  label: string | null;
  amountMillimes: number;
  status: string;
  provider: string;
  createdAt: string;
  paidAt: string | null;
}

/** Short human invoice number: `TWL-<yyyymm>-<last 6 of id>`. */
export function invoiceNumber(payment: { id: string; createdAt: Date }): string {
  const ym = payment.createdAt.toISOString().slice(0, 7).replace('-', '');
  return `TWL-${ym}-${payment.id.slice(-6).toUpperCase()}`;
}

/** Payments of the business (all purposes), newest first, with a readable label. */
export async function listInvoices(businessId: string, options: { cursor?: string; limit?: number } = {}) {
  const limit = options.limit ?? 30;
  const rows = await prisma.payment.findMany({
    where: { businessId, purpose: { not: 'order' } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
    ...(options.cursor ? { cursor: { id: options.cursor }, skip: 1 } : {}),
  });
  const page = rows.slice(0, limit);
  const labels = await invoiceLabels(page);
  return {
    items: page.map((p) => toInvoiceView(p, labels.get(p.id) ?? null)),
    nextCursor: rows.length > limit ? (page[page.length - 1]?.id ?? null) : null,
  };
}

export function toInvoiceView(
  p: { id: string; purpose: string; refId: string; amountMillimes: number; status: string; provider: string; createdAt: Date; paidAt: Date | null },
  label: string | null,
): InvoiceView {
  return {
    id: p.id,
    number: invoiceNumber(p),
    purpose: p.purpose,
    refId: p.refId,
    label,
    amountMillimes: p.amountMillimes,
    status: p.status,
    provider: p.provider,
    createdAt: p.createdAt.toISOString(),
    paidAt: p.paidAt?.toISOString() ?? null,
  };
}

/** Venue / plan names shown next to each payment. */
export async function invoiceLabels(
  payments: { id: string; purpose: string; refId: string; meta: Prisma.JsonValue }[],
): Promise<Map<string, string>> {
  const ids = (purpose: string) => payments.filter((p) => p.purpose === purpose).map((p) => p.refId);
  const [boosts, banners, physical] = await Promise.all([
    prisma.boost.findMany({ where: { id: { in: ids('boost') } }, select: { id: true, type: true, venue: { select: { name: true } } } }),
    prisma.banner.findMany({ where: { id: { in: ids('banner') } }, select: { id: true, placement: true, venue: { select: { name: true } } } }),
    prisma.physicalMenuOrder.findMany({ where: { id: { in: ids('physical_menu') } }, select: { id: true, kind: true, venue: { select: { name: true } } } }),
  ]);
  const byRef = new Map<string, string>();
  for (const b of boosts) byRef.set(`boost:${b.id}`, `${b.type} · ${b.venue.name}`);
  for (const b of banners) byRef.set(`banner:${b.id}`, `${b.placement}${b.venue ? ` · ${b.venue.name}` : ''}`);
  for (const o of physical) byRef.set(`physical_menu:${o.id}`, `${o.kind} · ${o.venue.name}`);
  const result = new Map<string, string>();
  for (const p of payments) {
    if (p.purpose === 'subscription') {
      const meta = (p.meta ?? {}) as Record<string, unknown>;
      result.set(p.id, `${String(meta.plan ?? '')}${meta.kind ? ` · ${String(meta.kind)}` : ''}`);
    } else {
      const label = byRef.get(`${p.purpose}:${p.refId}`);
      if (label) result.set(p.id, label);
    }
  }
  return result;
}

