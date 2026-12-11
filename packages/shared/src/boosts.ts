/**
 * Boosts: area scopes, cap checks ("max N active boosts per placement per area"),
 * next available start date and price quotes from a config table.
 */
import type { AreaScopeKind, BoostDurationDays, BoostStatus, BoostType } from './constants/domain';
import type { GovernorateCode } from './constants/geography';
import { divRound, type Millimes } from './money';
import { normalizeText } from './text';

const MS_PER_DAY = 86_400_000;

export interface AreaScope {
  kind: AreaScopeKind;
  governorate: GovernorateCode | string;
  /** Required when `kind` is `neighborhood`. */
  neighborhood?: string | null;
}

/** Stable key of an area scope: `gov:tunis` or `hood:tunis:la marsa`. Use it to group boosts per area. */
export function areaScopeKey(scope: AreaScope): string {
  if (scope.kind === 'neighborhood') {
    return `hood:${scope.governorate}:${normalizeText(scope.neighborhood ?? '')}`;
  }
  return `gov:${scope.governorate}`;
}

export interface AreaLocation {
  governorate?: string | null;
  neighborhood?: string | null;
}

/** Does a boost/banner scope cover a viewer (or search) location? */
export function scopeCoversLocation(scope: AreaScope, location: AreaLocation): boolean {
  if (!location.governorate || scope.governorate !== location.governorate) return false;
  if (scope.kind === 'governorate') return true;
  return (
    normalizeText(scope.neighborhood ?? '') === normalizeText(location.neighborhood ?? '') &&
    normalizeText(scope.neighborhood ?? '') !== ''
  );
}

export interface BoostWindow {
  startsAt: Date | string;
  endsAt: Date | string;
  status?: BoostStatus;
}

const toMs = (d: Date | string): number => (typeof d === 'string' ? Date.parse(d) : d.getTime());

/** A boost is live when its status is `active` and `now` is inside `[startsAt, endsAt)`. */
export function isBoostLive(boost: BoostWindow, now: Date = new Date()): boolean {
  if (boost.status && boost.status !== 'active') return false;
  const t = now.getTime();
  return toMs(boost.startsAt) <= t && t < toMs(boost.endsAt);
}

/** Boosts that hold a slot: active ones and those awaiting payment. */
export function occupiesSlot(boost: BoostWindow): boolean {
  return (
    boost.status === undefined || boost.status === 'active' || boost.status === 'pending_payment'
  );
}

export function boostEnd(startsAt: Date, durationDays: number): Date {
  return new Date(startsAt.getTime() + durationDays * MS_PER_DAY);
}

/** Highest number of simultaneously running boosts inside `[start, end)`. */
export function maxConcurrentBoosts(
  existing: readonly BoostWindow[],
  start: Date,
  end: Date,
): number {
  const s = start.getTime();
  const e = end.getTime();
  const points: { t: number; delta: number }[] = [];
  for (const b of existing) {
    if (!occupiesSlot(b)) continue;
    const bs = Math.max(toMs(b.startsAt), s);
    const be = Math.min(toMs(b.endsAt), e);
    if (bs >= be) continue;
    points.push({ t: bs, delta: 1 }, { t: be, delta: -1 });
  }
  // ends before starts at the same instant: intervals are half-open
  points.sort((a, b) => a.t - b.t || a.delta - b.delta);
  let cur = 0;
  let max = 0;
  for (const p of points) {
    cur += p.delta;
    if (cur > max) max = cur;
  }
  return max;
}

export interface BoostCapResult {
  ok: boolean;
  /** Peak number of boosts already booked during the requested window. */
  concurrent: number;
  cap: number;
  /** Earliest start at which the full duration fits under the cap (equals the request when `ok`). */
  nextAvailableStart: Date;
}

/**
 * Earliest start ≥ `requestedStart` such that a boost of `durationDays` never exceeds `cap`
 * concurrent boosts. `existing` must already be filtered to the same boost type + area.
 */
export function nextAvailableStart(
  existing: readonly BoostWindow[],
  cap: number,
  requestedStart: Date,
  durationDays: number,
): Date {
  if (cap <= 0) throw new RangeError('cap must be positive');
  const candidates = new Set<number>([requestedStart.getTime()]);
  for (const b of existing) {
    if (!occupiesSlot(b)) continue;
    const end = toMs(b.endsAt);
    if (end > requestedStart.getTime()) candidates.add(end);
  }
  const sorted = [...candidates].sort((a, b) => a - b);
  for (const t of sorted) {
    const start = new Date(t);
    if (maxConcurrentBoosts(existing, start, boostEnd(start, durationDays)) < cap) return start;
  }
  // Unreachable: after the last boost ends, concurrency is 0 < cap.
  return new Date(sorted[sorted.length - 1] ?? requestedStart.getTime());
}

/** Cap check for a requested boost window, with the next available start when full. */
export function checkBoostCap(
  existing: readonly BoostWindow[],
  cap: number,
  requestedStart: Date,
  durationDays: number,
): BoostCapResult {
  const concurrent = maxConcurrentBoosts(
    existing,
    requestedStart,
    boostEnd(requestedStart, durationDays),
  );
  const ok = concurrent < cap;
  return {
    ok,
    concurrent,
    cap,
    nextAvailableStart: ok
      ? requestedStart
      : nextAvailableStart(existing, cap, requestedStart, durationDays),
  };
}

/** A booked boost with its area, for {@link competingBoostGroups}. */
export interface ScopedBoostWindow extends BoostWindow {
  scopeKey: string;
}

/**
 * Boosts competing with a booking for the same shelf. A viewer of a neighborhood sees its own
 * boosts AND those of the whole governorate, so the cap applies to both together:
 * - a neighborhood booking competes with that neighborhood + the governorate;
 * - a governorate booking is shown in every neighborhood: one group per booked neighborhood, each
 *   with the governorate-wide boosts.
 * `booked` = boosts of the same type in the same governorate (any scope).
 */
export function competingBoostGroups<T extends ScopedBoostWindow>(
  booked: readonly T[],
  scope: AreaScope,
): T[][] {
  const govKey = areaScopeKey({ kind: 'governorate', governorate: scope.governorate });
  const wide = booked.filter((b) => b.scopeKey === govKey);
  const hoodKeys =
    scope.kind === 'neighborhood'
      ? [areaScopeKey(scope)]
      : [...new Set(booked.map((b) => b.scopeKey).filter((key) => key !== govKey))];
  if (hoodKeys.length === 0) return [wide];
  return hoodKeys.map((key) => [...wide, ...booked.filter((b) => b.scopeKey === key)]);
}

/** {@link checkBoostCap} over several groups: the booking must fit under the cap in each of them. */
export function checkBoostCapGroups(
  groups: readonly (readonly BoostWindow[])[],
  cap: number,
  requestedStart: Date,
  durationDays: number,
): BoostCapResult {
  const peak = (start: Date): number =>
    Math.max(
      0,
      ...groups.map((g) => maxConcurrentBoosts(g, start, boostEnd(start, durationDays))),
    );
  const concurrent = peak(requestedStart);
  if (concurrent < cap) return { ok: true, concurrent, cap, nextAvailableStart: requestedStart };
  if (cap <= 0) throw new RangeError('cap must be positive');
  const ends = new Set(
    groups
      .flat()
      .filter(occupiesSlot)
      .map((b) => toMs(b.endsAt))
      .filter((t) => t > requestedStart.getTime()),
  );
  const sorted = [...ends].sort((a, b) => a - b);
  const next = sorted.find((t) => peak(new Date(t)) < cap) ?? sorted[sorted.length - 1];
  return {
    ok: false,
    concurrent,
    cap,
    nextAvailableStart: new Date(next ?? requestedStart.getTime()),
  };
}

export interface BoostPricingConfig {
  /** Price for a neighborhood-scope boost, per type and duration (millimes). */
  prices: Record<BoostType, Record<BoostDurationDays, Millimes>>;
  /** Multiplier applied for governorate scope, in percent (250 = ×2.5). */
  governorateMultiplierPercent: number;
  /** Max simultaneously active boosts per placement, per area (governorate + neighborhood scopes together). */
  caps: Record<BoostType, number>;
}

/** Seed defaults; the admin edits them in "Plans & pricing config". */
export const DEFAULT_BOOST_PRICING: BoostPricingConfig = {
  prices: {
    featured_home: { 3: 15_000, 7: 29_000, 14: 49_000, 30: 89_000 },
    top_search: { 3: 12_000, 7: 24_000, 14: 42_000, 30: 75_000 },
    map_pin: { 3: 8_000, 7: 15_000, 14: 26_000, 30: 45_000 },
    event_highlight: { 3: 9_000, 7: 18_000, 14: 30_000, 30: 55_000 },
  },
  governorateMultiplierPercent: 250,
  caps: {
    featured_home: 5,
    // Only 2 top_search boosts are ever pinned, so we never sell more than 2 per area + category.
    top_search: 2,
    map_pin: 10,
    event_highlight: 5,
  },
};

export interface BoostQuoteParams {
  type: BoostType;
  scopeKind: AreaScopeKind;
  durationDays: BoostDurationDays;
}

export interface BoostQuote {
  priceMillimes: Millimes;
  perDayMillimes: Millimes;
  durationDays: BoostDurationDays;
}

export function quoteBoost(
  input: BoostQuoteParams,
  config: BoostPricingConfig = DEFAULT_BOOST_PRICING,
): BoostQuote {
  const base = config.prices[input.type]?.[input.durationDays];
  if (base === undefined)
    throw new RangeError(`No boost price for ${input.type} / ${input.durationDays} days`);
  const priceMillimes =
    input.scopeKind === 'governorate'
      ? divRound(base * config.governorateMultiplierPercent, 100)
      : base;
  return {
    priceMillimes,
    perDayMillimes: divRound(priceMillimes, input.durationDays),
    durationDays: input.durationDays,
  };
}

/**
 * Estimated reach = average daily impressions observed in the area × duration.
 * Returns a rounded range (±25 %) because past impressions are only an indication.
 */
export function estimateReach(
  avgDailyImpressions: number,
  durationDays: number,
): { low: number; high: number } {
  const total = Math.max(0, avgDailyImpressions) * durationDays;
  const round = (n: number): number =>
    n < 100 ? Math.round(n / 10) * 10 : Math.round(n / 50) * 50;
  return { low: round(total * 0.75), high: round(total * 1.25) };
}

/** Click-through rate in percent with one decimal (e.g. 3.4). 0 when there are no impressions. */
export function ctrPercent(clicks: number, impressions: number): number {
  if (impressions <= 0) return 0;
  return Math.round((clicks / impressions) * 1000) / 10;
}
