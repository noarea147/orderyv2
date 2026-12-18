/**
 * Boosts (spec §6.9): quote (price from the admin pricing config, estimated reach, cap check with
 * the next available start), purchase (pending_payment → Konnect → active via the payment hook),
 * premium perk (one free `featured_home` boost per local month), cancel, list and results.
 *
 * Lifecycle and time: a boost is *live* while `status = active` and `startsAt <= now < endsAt`
 * (`now` = the request clock, mockable in tests / e2e). Public feeds use the same rule, so a boost
 * stops showing the moment it ends even before the daily job flips its status to `ended`.
 */
import { prisma, getPricingConfig, type Boost, type BoostType, type Prisma } from '@ordery/db';
import {
  addDaysToLocalDate,
  areaScopeKey,
  boostEnd,
  checkBoostCapGroups,
  competingBoostGroups,
  ctrPercent,
  estimateReach,
  isBoostLive,
  localDayBounds,
  quoteBoost,
  TOP_SEARCH_MAX_PINNED,
  toLocalDate,
  type AreaScope,
  type BoostCapResult,
  type BoostDurationDays,
  type BoostPricingConfig,
} from '@ordery/shared';
import { audit } from '../audit';
import type { AuthContext } from '../auth/context';
import { ApiError } from '../errors';
import { createPayment, markRefunded, settlePayment, toPaymentDto } from '../payments';
import { getBusinessPlan } from '../plan';
import { requireVenueAccess } from '../rbac';
import { log } from '../logger';
import { notifyOwner } from '../billing/notify';

const DAY_MS = 86_400_000;
/** An unpaid boost holds its slot this long (then the slot is released for others). */
export const PENDING_HOLD_MS = 30 * 60 * 1000;
/** Unpaid boosts older than this are cancelled by the daily job. */
export const PENDING_EXPIRY_MS = 24 * 60 * 60 * 1000;
/** Furthest start date an owner can book. */
export const MAX_ADVANCE_DAYS = 90;

type Db = Prisma.TransactionClient | typeof prisma;

export type BoostDisplayStatus = 'pending_payment' | 'scheduled' | 'live' | 'ended' | 'cancelled';

export interface BoostRequest {
  venueId: string;
  type: BoostType;
  scope: { kind: 'governorate' | 'neighborhood'; governorate: string; neighborhood?: string | null };
  durationDays: BoostDurationDays;
  startsAt?: Date;
  eventId?: string | null;
}

export interface BoostQuoteResult {
  type: BoostType;
  scope: AreaScope;
  scopeKey: string;
  durationDays: number;
  startsAt: string;
  endsAt: string;
  /** Price before the premium perk. */
  basePriceMillimes: number;
  discountMillimes: number;
  /** What the owner pays (0 when the free monthly boost covers it). */
  priceMillimes: number;
  perDayMillimes: number;
  freePerkApplied: boolean;
  freeMonthlyBoostAvailable: boolean;
  freeMonthlyBoostDays: number;
  available: boolean;
  cap: number;
  concurrent: number;
  nextAvailableStart: string;
  estimatedReach: { low: number; high: number };
  /** Where the reach estimate comes from (shown as a hint). */
  reachBasis: 'area_history' | 'type_history' | 'area_views' | 'none';
  event: { id: string; title: string } | null;
}

export async function boostPricing(db: Db = prisma): Promise<BoostPricingConfig> {
  const config = await getPricingConfig(db);
  return config.boost as unknown as BoostPricingConfig;
}

export function displayStatus(boost: Pick<Boost, 'status' | 'startsAt' | 'endsAt'>, now: Date): BoostDisplayStatus {
  if (boost.status === 'pending_payment') return 'pending_payment';
  if (boost.status === 'cancelled') return 'cancelled';
  if (boost.status === 'ended' || boost.endsAt.getTime() <= now.getTime()) return 'ended';
  return boost.startsAt.getTime() > now.getTime() ? 'scheduled' : 'live';
}

/** Start of the current local (Africa/Tunis) month. */
export function localMonthStart(now: Date): Date {
  const today = toLocalDate(now);
  return localDayBounds(`${today.slice(0, 8)}01`).start;
}

/** Max boosts of a placement shown together in an area. */
function placementCap(pricing: BoostPricingConfig, type: BoostType): number {
  const cap = pricing.caps[type] ?? 5;
  // Search never pins more than this, whatever the config says: a slot above it would not be shown.
  return type === 'top_search' ? Math.min(cap, TOP_SEARCH_MAX_PINNED) : cap;
}

/**
 * Serializes bookings and activations of a placement in a governorate (its neighborhoods share
 * slots with the governorate-wide boosts) until the end of the transaction.
 */
async function lockPlacement(tx: Prisma.TransactionClient, type: BoostType, governorate: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtext(${`boost:${type}:${governorate}`}))`;
}

/**
 * Cap check of a window against every boost it would be shown with: active ones and bookings whose
 * payment hold is still running. `excludeId` = the boost being paid / activated itself.
 */
async function checkSlot(
  db: Db,
  request: { type: BoostType; scope: AreaScope; startsAt: Date; durationDays: number; cap: number },
  now: Date,
  excludeId?: string,
): Promise<BoostCapResult> {
  const booked = await db.boost.findMany({
    where: {
      type: request.type,
      governorate: request.scope.governorate,
      endsAt: { gt: now },
      OR: [
        { status: 'active' },
        { status: 'pending_payment', createdAt: { gt: new Date(now.getTime() - PENDING_HOLD_MS) } },
      ],
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: { startsAt: true, endsAt: true, status: true, scopeKey: true },
  });
  return checkBoostCapGroups(competingBoostGroups(booked, request.scope), request.cap, request.startsAt, request.durationDays);
}

const scopeOf = (b: Pick<Boost, 'scopeKind' | 'governorate' | 'neighborhood'>): AreaScope => ({
  kind: b.scopeKind,
  governorate: b.governorate,
  neighborhood: b.neighborhood,
});

/** Is the premium free monthly boost still unused this local month? */
export async function freeMonthlyBoostState(
  businessId: string,
  now: Date,
  db: Db = prisma,
): Promise<{ days: number; available: boolean; usedAt: Date | null }> {
  const plan = await getBusinessPlan(businessId, db);
  const days = plan.limits.monthlyFreeFeaturedBoostDays;
  if (days <= 0) return { days: 0, available: false, usedAt: null };
  const used = await db.boost.findFirst({
    where: {
      freePlanPerk: true,
      status: { not: 'cancelled' },
      venue: { businessId },
      createdAt: { gte: localMonthStart(now) },
    },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  });
  return { days, available: !used, usedAt: used?.createdAt ?? null };
}

interface ReachEstimate {
  avgDaily: number;
  basis: BoostQuoteResult['reachBasis'];
}

/**
 * Average daily impressions one boost of this placement got in this area (past 90 days); falls
 * back to the same placement anywhere in the governorate, then to the venue views of the area.
 */
export async function estimateDailyImpressions(
  type: BoostType,
  scope: AreaScope,
  scopeKey: string,
  now: Date,
  db: Db = prisma,
): Promise<ReachEstimate> {
  const since = new Date(now.getTime() - 90 * DAY_MS);
  const perBoostDay = async (where: Prisma.BoostWhereInput): Promise<number | null> => {
    const rows = await db.boost.findMany({
      where: { ...where, type, status: { in: ['active', 'ended'] }, startsAt: { gte: since, lt: now } },
      select: { startsAt: true, endsAt: true, impressions: true },
    });
    let days = 0;
    let impressions = 0;
    for (const r of rows) {
      const end = Math.min(r.endsAt.getTime(), now.getTime());
      const d = (end - r.startsAt.getTime()) / DAY_MS;
      if (d <= 0.25) continue;
      days += d;
      impressions += r.impressions;
    }
    return days >= 1 ? impressions / days : null;
  };
  const area = await perBoostDay({ scopeKey });
  if (area !== null) return { avgDaily: area, basis: 'area_history' };
  const typeWide = await perBoostDay({ governorate: scope.governorate });
  if (typeWide !== null) return { avgDaily: typeWide, basis: 'type_history' };
  const venueWhere: Prisma.VenueWhereInput = {
    status: 'published',
    governorate: scope.governorate,
    ...(scope.kind === 'neighborhood' && scope.neighborhood
      ? { neighborhood: { equals: scope.neighborhood, mode: 'insensitive' } }
      : {}),
  };
  const views = await db.analyticsEvent.count({
    where: {
      type: { in: ['venue_view', 'menu_view'] },
      createdAt: { gte: new Date(now.getTime() - 30 * DAY_MS), lt: now },
      venue: venueWhere,
    },
  });
  if (views > 0) return { avgDaily: views / 30, basis: 'area_views' };
  return { avgDaily: 0, basis: 'none' };
}

async function loadVenueForBoost(venueId: string) {
  const venue = await prisma.venue.findUnique({
    where: { id: venueId },
    select: { id: true, slug: true, name: true, businessId: true, governorate: true, neighborhood: true, status: true },
  });
  if (!venue) throw new ApiError('NOT_FOUND', 'Venue not found');
  return venue;
}

function normalizeScope(request: BoostRequest, venue: { governorate: string }): AreaScope {
  if (request.scope.governorate !== venue.governorate) {
    throw new ApiError('VALIDATION_ERROR', 'A boost can only target the governorate of the venue', {
      details: { fieldErrors: { 'scope.governorate': ['scope_outside_venue_governorate'] } },
    });
  }
  return request.scope.kind === 'neighborhood'
    ? { kind: 'neighborhood', governorate: request.scope.governorate, neighborhood: (request.scope.neighborhood ?? '').trim() }
    : { kind: 'governorate', governorate: request.scope.governorate, neighborhood: null };
}

async function checkEvent(request: BoostRequest, venueId: string, now: Date, db: Db) {
  if (request.type !== 'event_highlight') return null;
  if (!request.eventId) {
    throw new ApiError('VALIDATION_ERROR', 'An event is required', {
      details: { fieldErrors: { eventId: ['event_required'] } },
    });
  }
  const event = await db.event.findFirst({
    where: { id: request.eventId, venueId },
    select: { id: true, title: true, status: true, endsAt: true, rrule: true },
  });
  if (!event) throw new ApiError('NOT_FOUND', 'Event not found');
  if (event.status !== 'published' || (!event.rrule && event.endsAt.getTime() <= now.getTime())) {
    throw new ApiError('VALIDATION_ERROR', 'Only upcoming published events can be highlighted', {
      details: { fieldErrors: { eventId: ['event_not_upcoming'] } },
    });
  }
  return { id: event.id, title: event.title };
}

function resolveStart(requested: Date | undefined, now: Date): Date {
  if (!requested || requested.getTime() <= now.getTime()) return now;
  if (requested.getTime() > now.getTime() + MAX_ADVANCE_DAYS * DAY_MS) {
    throw new ApiError('VALIDATION_ERROR', `Boosts can be booked at most ${MAX_ADVANCE_DAYS} days ahead`, {
      details: { fieldErrors: { startsAt: ['too_far_ahead'] } },
    });
  }
  return requested;
}

/** Price, perk, cap and reach for a requested boost (no side effects). */
export async function quote(request: BoostRequest, now: Date, db: Db = prisma): Promise<BoostQuoteResult> {
  const venue = await loadVenueForBoost(request.venueId);
  const scope = normalizeScope(request, venue);
  const scopeKey = areaScopeKey(scope);
  const event = await checkEvent(request, venue.id, now, db);
  const startsAt = resolveStart(request.startsAt, now);
  const pricing = await boostPricing(db);
  const cap = placementCap(pricing, request.type);
  const [capCheck, perk, reach] = await Promise.all([
    checkSlot(db, { type: request.type, scope, startsAt, durationDays: request.durationDays, cap }, now),
    freeMonthlyBoostState(venue.businessId, now, db),
    estimateDailyImpressions(request.type, scope, scopeKey, now, db),
  ]);
  const base = quoteBoost({ type: request.type, scopeKind: scope.kind, durationDays: request.durationDays }, pricing);
  let discount = 0;
  const perkEligible = request.type === 'featured_home' && perk.available && perk.days > 0;
  if (perkEligible) {
    if (request.durationDays <= perk.days) {
      discount = base.priceMillimes;
    } else {
      // Longer boost: the free days are deducted at the price of the matching duration.
      const freeDuration = perk.days as BoostDurationDays;
      const freePart = pricing.prices[request.type]?.[freeDuration];
      const freeQuote =
        freePart !== undefined
          ? quoteBoost({ type: request.type, scopeKind: scope.kind, durationDays: freeDuration }, pricing).priceMillimes
          : base.perDayMillimes * perk.days;
      discount = Math.min(base.priceMillimes, freeQuote);
    }
  }
  return {
    type: request.type,
    scope,
    scopeKey,
    durationDays: request.durationDays,
    startsAt: startsAt.toISOString(),
    endsAt: boostEnd(startsAt, request.durationDays).toISOString(),
    basePriceMillimes: base.priceMillimes,
    discountMillimes: discount,
    priceMillimes: base.priceMillimes - discount,
    perDayMillimes: base.perDayMillimes,
    freePerkApplied: discount > 0,
    freeMonthlyBoostAvailable: perk.available && perk.days > 0,
    freeMonthlyBoostDays: perk.days,
    available: capCheck.ok,
    cap,
    concurrent: capCheck.concurrent,
    nextAvailableStart: capCheck.nextAvailableStart.toISOString(),
    estimatedReach: estimateReach(reach.avgDaily, request.durationDays),
    reachBasis: reach.basis,
    event,
  };
}

export interface BoostView {
  id: string;
  venueId: string;
  venueName: string;
  type: BoostType;
  scope: { kind: string; governorate: string; neighborhood: string | null };
  eventId: string | null;
  eventTitle: string | null;
  startsAt: string;
  endsAt: string;
  durationDays: number;
  priceMillimes: number;
  freePlanPerk: boolean;
  status: Boost['status'];
  displayStatus: BoostDisplayStatus;
  impressions: number;
  clicks: number;
  ctrPercent: number;
  /** Pending Konnect payment to (re)open, if any. */
  paymentId: string | null;
  createdAt: string;
}

type BoostWithRefs = Boost & { venue: { name: string }; event: { title: string } | null };

export function toBoostView(boost: BoostWithRefs, now: Date, paymentId: string | null = null): BoostView {
  return {
    id: boost.id,
    venueId: boost.venueId,
    venueName: boost.venue.name,
    type: boost.type,
    scope: { kind: boost.scopeKind, governorate: boost.governorate, neighborhood: boost.neighborhood },
    eventId: boost.eventId,
    eventTitle: boost.event?.title ?? null,
    startsAt: boost.startsAt.toISOString(),
    endsAt: boost.endsAt.toISOString(),
    durationDays: boost.durationDays,
    priceMillimes: boost.priceMillimes,
    freePlanPerk: boost.freePlanPerk,
    status: boost.status,
    displayStatus: displayStatus(boost, now),
    impressions: boost.impressions,
    clicks: boost.clicks,
    ctrPercent: ctrPercent(boost.clicks, boost.impressions),
    paymentId,
    createdAt: boost.createdAt.toISOString(),
  };
}

const BOOST_INCLUDE = { venue: { select: { name: true } }, event: { select: { title: true } } } as const;

async function pendingPaymentIds(boostIds: string[]): Promise<Map<string, string>> {
  if (boostIds.length === 0) return new Map();
  const payments = await prisma.payment.findMany({
    where: { purpose: 'boost', refId: { in: boostIds }, status: 'pending' },
    orderBy: { createdAt: 'desc' },
    select: { id: true, refId: true },
  });
  const map = new Map<string, string>();
  for (const p of payments) if (!map.has(p.refId)) map.set(p.refId, p.id);
  return map;
}

export async function listBoosts(venueId: string, now: Date): Promise<BoostView[]> {
  const rows = await prisma.boost.findMany({
    where: { venueId },
    include: BOOST_INCLUDE,
    orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }],
    take: 100,
  });
  const pending = await pendingPaymentIds(rows.filter((r) => r.status === 'pending_payment').map((r) => r.id));
  const views = rows.map((r) => toBoostView(r, now, pending.get(r.id) ?? null));
  const rank: Record<BoostDisplayStatus, number> = { live: 0, pending_payment: 1, scheduled: 2, ended: 3, cancelled: 4 };
  return views.sort((a, b) => rank[a.displayStatus] - rank[b.displayStatus]);
}

export async function getBoost(boostId: string, now: Date): Promise<BoostView> {
  const row = await prisma.boost.findUnique({ where: { id: boostId }, include: BOOST_INCLUDE });
  if (!row) throw new ApiError('NOT_FOUND', 'Boost not found');
  const pending = row.status === 'pending_payment' ? await pendingPaymentIds([row.id]) : new Map<string, string>();
  return toBoostView(row, now, pending.get(row.id) ?? null);
}

/** Loads the boost and checks the caller's access to its venue. */
export async function requireBoost(auth: AuthContext, boostId: string, action: 'boost:read' | 'boost:purchase') {
  const boost = await prisma.boost.findUnique({ where: { id: boostId }, select: { id: true, venueId: true } });
  if (!boost) throw new ApiError('NOT_FOUND', 'Boost not found');
  const venue = await requireVenueAccess(auth, boost.venueId, action);
  return { boostId: boost.id, venue };
}

function capReached(slot: BoostCapResult): ApiError {
  return new ApiError('BOOST_CAP_REACHED', 'This placement is full for these dates', {
    details: { cap: slot.cap, concurrent: slot.concurrent, nextAvailableStart: slot.nextAvailableStart.toISOString() },
  });
}

export interface CreateBoostResult {
  boost: BoostView;
  /** Null when nothing has to be paid (free monthly boost). */
  payment: ReturnType<typeof toPaymentDto> | null;
}

/**
 * Books a boost. The cap is re-checked under a per-placement advisory lock, so two owners racing for
 * the last slot cannot both get it. Paid boosts start as `pending_payment` with a Konnect payment;
 * free (premium perk) boosts are active immediately.
 */
export async function createBoost(
  request: BoostRequest,
  actor: { userId: string | null; auth: AuthContext },
  now: Date,
): Promise<CreateBoostResult> {
  const venue = await loadVenueForBoost(request.venueId);
  if (venue.status !== 'published') {
    throw new ApiError('CONFLICT', 'Publish the venue before boosting it', { details: { reason: 'venue_not_published' } });
  }
  const result = await prisma.$transaction(async (tx) => {
    const q = await quote(request, now, tx);
    await lockPlacement(tx, q.type, q.scope.governorate);
    // Re-check inside the lock (the quote above may have raced with another purchase).
    const startsAt = new Date(q.startsAt);
    const slot = await checkSlot(tx, { type: q.type, scope: q.scope, startsAt, durationDays: request.durationDays, cap: q.cap }, now);
    if (!slot.ok) throw capReached(slot);
    const free = q.priceMillimes === 0;
    const boost = await tx.boost.create({
      data: {
        venueId: venue.id,
        eventId: q.event?.id ?? null,
        type: q.type,
        scopeKind: q.scope.kind,
        governorate: q.scope.governorate,
        neighborhood: q.scope.neighborhood ?? null,
        scopeKey: q.scopeKey,
        startsAt,
        endsAt: boostEnd(startsAt, request.durationDays),
        durationDays: request.durationDays,
        priceMillimes: q.priceMillimes,
        status: free ? 'active' : 'pending_payment',
        freePlanPerk: q.freePerkApplied,
        createdAt: now,
      },
      include: BOOST_INCLUDE,
    });
    if (q.freePerkApplied) {
      await tx.subscription.updateMany({ where: { businessId: venue.businessId }, data: { freeBoostUsedAt: now } });
    }
    const payment = free
      ? null
      : await createPayment({
          purpose: 'boost',
          refId: boost.id,
          amountMillimes: q.priceMillimes,
          provider: 'konnect',
          userId: actor.userId,
          businessId: venue.businessId,
          meta: { type: q.type, scopeKey: q.scopeKey, durationDays: request.durationDays, freePerk: q.freePerkApplied },
          db: tx,
        });
    return { boost, payment, q };
  });
  await audit(actor.auth, 'boost.create', 'boost', result.boost.id, {
    type: result.q.type,
    scope: result.q.scopeKey,
    durationDays: request.durationDays,
    priceMillimes: result.q.priceMillimes,
    freePerk: result.q.freePerkApplied,
  });
  if (!result.payment) {
    await notifyOwner({
      businessId: venue.businessId,
      type: 'boost_started',
      key: 'boostStarted',
      params: { venue: venue.name },
      url: `/dashboard/boosts/${result.boost.id}`,
      venueSlug: venue.slug,
    });
  }
  return {
    boost: toBoostView(result.boost, now, result.payment?.id ?? null),
    payment: result.payment ? toPaymentDto(result.payment) : null,
  };
}

/**
 * (Re)opens the Konnect payment of an unpaid boost (e.g. after a failed attempt). Once its hold is
 * over the slot may be gone: then 409 `BOOST_CAP_REACHED` with the next available start.
 */
export async function boostPayment(boostId: string, userId: string | null, now: Date) {
  const boost = await prisma.boost.findUnique({ where: { id: boostId }, include: { venue: { select: { businessId: true } } } });
  if (!boost) throw new ApiError('NOT_FOUND', 'Boost not found');
  if (boost.status !== 'pending_payment') {
    throw new ApiError('CONFLICT', 'This boost does not need a payment', { details: { status: boost.status } });
  }
  if (boost.createdAt.getTime() < now.getTime() - PENDING_EXPIRY_MS) {
    throw new ApiError('CONFLICT', 'This booking expired, please book again', { details: { reason: 'expired' } });
  }
  if (!holdsSlot(boost, now)) {
    const startsAt = boost.startsAt.getTime() < now.getTime() ? now : boost.startsAt;
    const cap = placementCap(await boostPricing(), boost.type);
    const slot = await checkSlot(prisma, { type: boost.type, scope: scopeOf(boost), startsAt, durationDays: boost.durationDays, cap }, now, boost.id);
    if (!slot.ok) throw capReached(slot);
  }
  const payment = await createPayment({
    purpose: 'boost',
    refId: boost.id,
    amountMillimes: boost.priceMillimes,
    provider: 'konnect',
    userId,
    businessId: boost.venue.businessId,
    meta: { type: boost.type, scopeKey: boost.scopeKey, durationDays: boost.durationDays },
  });
  return toPaymentDto(payment);
}

/** Does an unpaid booking still reserve its slot? */
function holdsSlot(boost: Pick<Boost, 'createdAt'>, now: Date): boolean {
  return boost.createdAt.getTime() > now.getTime() - PENDING_HOLD_MS;
}

/**
 * Payment hook: activates the boost. When the payment arrives after the planned start, the window
 * is moved so the owner still gets the full duration. The cap holds for the final window too: paid
 * within the hold, the boost falls back to the window it reserved; paid later, with the slot gone,
 * it is scheduled for the next free one (the owner may still cancel it and be refunded). Idempotent.
 */
export async function activatePaidBoost(boostId: string, paidAt: Date): Promise<void> {
  const boost = await prisma.boost.findUnique({ where: { id: boostId }, include: { venue: { select: { businessId: true, name: true, slug: true } } } });
  if (!boost) {
    log().warn({ boostId }, 'paid boost not found');
    return;
  }
  if (boost.status === 'active' || boost.status === 'ended') return;
  const cap = placementCap(await boostPricing(), boost.type);
  const startsAt = await prisma.$transaction(async (tx) => {
    await lockPlacement(tx, boost.type, boost.governorate);
    const wanted = boost.startsAt.getTime() < paidAt.getTime() ? paidAt : boost.startsAt;
    const slot = await checkSlot(tx, { type: boost.type, scope: scopeOf(boost), startsAt: wanted, durationDays: boost.durationDays, cap }, paidAt, boost.id);
    const start = slot.ok ? wanted : holdsSlot(boost, paidAt) ? boost.startsAt : slot.nextAvailableStart;
    const updated = await tx.boost.updateMany({
      where: { id: boost.id, status: boost.status },
      data: { status: 'active', startsAt: start, endsAt: boostEnd(start, boost.durationDays) },
    });
    return updated.count === 0 ? null : start;
  });
  if (!startsAt) return;
  await notifyOwner({
    businessId: boost.venue.businessId,
    type: 'boost_started',
    key: startsAt.getTime() > paidAt.getTime() ? 'boostScheduled' : 'boostStarted',
    params: { venue: boost.venue.name, date: toLocalDate(startsAt) },
    url: `/dashboard/boosts/${boost.id}`,
    venueSlug: boost.venue.slug,
    email: true,
  });
}

/** Payment hook (failed / cancelled): the unpaid boost releases its slot. */
export async function releaseUnpaidBoost(boostId: string): Promise<void> {
  await prisma.boost.updateMany({ where: { id: boostId, status: 'pending_payment' }, data: { status: 'cancelled' } });
}

/**
 * Owner cancellation: an unpaid boost is dropped; a paid boost that has not started yet is
 * cancelled and its payment marked refunded. A running boost cannot be cancelled.
 */
export async function cancelBoost(boostId: string, auth: AuthContext, now: Date): Promise<BoostView> {
  const boost = await prisma.boost.findUnique({ where: { id: boostId } });
  if (!boost) throw new ApiError('NOT_FOUND', 'Boost not found');
  const status = displayStatus(boost, now);
  if (status === 'pending_payment') {
    const pending = await prisma.payment.findMany({ where: { purpose: 'boost', refId: boost.id, status: 'pending' }, select: { id: true } });
    for (const p of pending) await settlePayment(p.id, 'cancelled', { reason: 'boost_cancelled' });
    await prisma.boost.updateMany({ where: { id: boost.id, status: 'pending_payment' }, data: { status: 'cancelled' } });
  } else if (status === 'scheduled') {
    await prisma.boost.update({ where: { id: boost.id }, data: { status: 'cancelled' } });
    const paid = await prisma.payment.findMany({ where: { purpose: 'boost', refId: boost.id, status: 'paid' }, select: { id: true } });
    for (const p of paid) await markRefunded(p.id);
  } else {
    throw new ApiError('CONFLICT', 'Only unpaid or not yet started boosts can be cancelled', {
      details: { status },
    });
  }
  await audit(auth, 'boost.cancel', 'boost', boost.id, { from: status });
  return getBoost(boost.id, now);
}

export interface BoostResultsView {
  boost: BoostView;
  ctrPercent: number;
  /** Venue page views during the boost window (so far). */
  resultingVenueViews: number;
  /** Venue page views during the same span right before the boost. */
  previousVenueViews: number;
  /** Relative change of venue views vs the previous window, in percent (null: no baseline). */
  venueViewsLiftPercent: number | null;
  daily: { date: string; impressions: number; clicks: number; venueViews: number }[];
}

/** Results page: impressions / clicks per day, CTR and venue views vs the window before. */
export async function boostResults(boostId: string, now: Date): Promise<BoostResultsView> {
  const view = await getBoost(boostId, now);
  const start = new Date(view.startsAt);
  const plannedEnd = new Date(view.endsAt);
  const end = new Date(Math.max(start.getTime(), Math.min(plannedEnd.getTime(), now.getTime())));
  const span = end.getTime() - start.getTime();
  const prevStart = new Date(start.getTime() - span);
  const [daily, views, prevViews] = await Promise.all([
    span > 0
      ? prisma.$queryRaw<{ d: string; type: string; c: bigint }[]>`
          SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Africa/Tunis', 'YYYY-MM-DD') AS d,
                 "type"::text AS type, count(*) AS c
          FROM "AnalyticsEvent"
          WHERE "venueId" = ${view.venueId} AND "createdAt" >= ${start} AND "createdAt" < ${end}
            AND (("type" IN ('boost_impression', 'boost_click') AND "meta"->>'boostId' = ${view.id})
              OR "type" = 'venue_view')
          GROUP BY 1, 2`
      : Promise.resolve([]),
    span > 0
      ? prisma.analyticsEvent.count({ where: { venueId: view.venueId, type: 'venue_view', createdAt: { gte: start, lt: end } } })
      : Promise.resolve(0),
    span > 0
      ? prisma.analyticsEvent.count({ where: { venueId: view.venueId, type: 'venue_view', createdAt: { gte: prevStart, lt: start } } })
      : Promise.resolve(0),
  ]);
  const byDate = new Map<string, { date: string; impressions: number; clicks: number; venueViews: number }>();
  if (span > 0) {
    const first = toLocalDate(start);
    const last = toLocalDate(new Date(end.getTime() - 1));
    for (let d = first, i = 0; d <= last && i < 400; d = addDaysToLocalDate(d, 1), i += 1) {
      byDate.set(d, { date: d, impressions: 0, clicks: 0, venueViews: 0 });
    }
  }
  for (const r of daily) {
    const p = byDate.get(r.d);
    if (!p) continue;
    if (r.type === 'boost_impression') p.impressions = Number(r.c);
    else if (r.type === 'boost_click') p.clicks = Number(r.c);
    else p.venueViews = Number(r.c);
  }
  return {
    boost: view,
    ctrPercent: view.ctrPercent,
    resultingVenueViews: views,
    previousVenueViews: prevViews,
    venueViewsLiftPercent: prevViews > 0 ? Math.round(((views - prevViews) / prevViews) * 1000) / 10 : null,
    daily: [...byDate.values()],
  };
}

/**
 * Daily job: ends boosts whose window is over (notifying the owner) and cancels unpaid bookings
 * older than 24 h. Public feeds never depend on it (they filter by time), it keeps statuses tidy.
 */
export async function expireBoosts(now: Date): Promise<{ ended: number; cancelledUnpaid: number }> {
  const ending = await prisma.boost.findMany({
    where: { status: 'active', endsAt: { lte: now } },
    include: { venue: { select: { businessId: true, name: true, slug: true } } },
  });
  let ended = 0;
  for (const b of ending) {
    const res = await prisma.boost.updateMany({ where: { id: b.id, status: 'active' }, data: { status: 'ended' } });
    if (res.count === 0) continue;
    ended += 1;
    await notifyOwner({
      businessId: b.venue.businessId,
      type: 'boost_ended',
      key: 'boostEnded',
      params: { venue: b.venue.name, impressions: b.impressions, clicks: b.clicks },
      url: `/dashboard/boosts/${b.id}`,
      venueSlug: b.venue.slug,
    });
  }
  const stale = await prisma.boost.findMany({
    where: { status: 'pending_payment', createdAt: { lt: new Date(now.getTime() - PENDING_EXPIRY_MS) } },
    select: { id: true },
  });
  for (const b of stale) {
    const pending = await prisma.payment.findMany({ where: { purpose: 'boost', refId: b.id, status: 'pending' }, select: { id: true } });
    for (const p of pending) await settlePayment(p.id, 'cancelled', { reason: 'expired' });
  }
  const cancelled = await prisma.boost.updateMany({
    where: { id: { in: stale.map((b) => b.id) }, status: 'pending_payment' },
    data: { status: 'cancelled' },
  });
  return { ended, cancelledUnpaid: cancelled.count };
}

/** True while the boost is shown in public feeds (status + time). */
export function isLive(boost: Pick<Boost, 'status' | 'startsAt' | 'endsAt'>, now: Date): boolean {
  return isBoostLive({ status: boost.status, startsAt: boost.startsAt, endsAt: boost.endsAt }, now);
}
