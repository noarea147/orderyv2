import { describe, expect, it } from 'vitest';
import {
  areaScopeKey,
  bayesianAverage,
  checkBoostCap,
  checkBoostCapGroups,
  checkPlanFeature,
  competingBoostGroups,
  checkPlanLimit,
  clampAnalyticsDays,
  ctrPercent,
  DEFAULT_BOOST_PRICING,
  DEFAULT_PLAN_LIMITS,
  DEFAULT_PLAN_PRICES_MILLIMES,
  distanceDecay,
  estimateReach,
  hasFeature,
  isBoostLive,
  maxConcurrentBoosts,
  nextAvailableStart,
  quoteBoost,
  rankVenues,
  recencyScore,
  resolvePlanLimits,
  scopeCoversLocation,
  scoreVenue,
  sortVenues,
  textRelevance,
  type BoostWindow,
  type RankableVenue,
} from '../src';

const now = new Date('2026-06-08T12:00:00Z');
const origin = { lat: 36.8782, lng: 10.3247 }; // La Marsa

function venue(partial: Partial<RankableVenue> & { id: string }): RankableVenue {
  return {
    name: `Venue ${partial.id}`,
    lat: origin.lat,
    lng: origin.lng,
    avgRating: 4,
    reviewCount: 20,
    menuUpdatedAt: now,
    ...partial,
  };
}

describe('ranking', () => {
  it('bayesianAverage pulls small samples towards the prior', () => {
    expect(bayesianAverage(5, 0)).toBeCloseTo(3.8, 5);
    expect(bayesianAverage(5, 1)).toBeLessThan(bayesianAverage(4.6, 200));
    expect(bayesianAverage(4.6, 200)).toBeGreaterThan(4.5);
    expect(bayesianAverage(1, 2)).toBeGreaterThan(bayesianAverage(1, 50));
    expect(bayesianAverage(4, 10, 3, 10)).toBe(3.5);
  });

  it('textRelevance: name > item > neighborhood, accent-insensitive', () => {
    const v = venue({
      id: 'a',
      name: 'Café des Délices',
      neighborhood: 'Sidi Bou Said',
      itemNames: ['Matcha latte', 'Ojja merguez'],
    });
    expect(textRelevance('', v)).toBe(1);
    expect(textRelevance('cafe des delices', v)).toBe(1);
    expect(textRelevance('café', v)).toBeGreaterThan(0.8);
    expect(textRelevance('cafe', v)).toBeGreaterThan(textRelevance('matcha', v));
    expect(textRelevance('matcha', v)).toBeGreaterThan(textRelevance('sidi bou', v));
    expect(textRelevance('ojja', v)).toBeGreaterThan(0);
    expect(textRelevance('pizza', v)).toBe(0);
    const ar = venue({ id: 'b', name: 'مقهى الياسمين', itemNames: ['قهوة عربي'] });
    expect(textRelevance('قهوة', ar)).toBeGreaterThan(0);
  });

  it('distance decay and recency', () => {
    expect(distanceDecay(0)).toBe(1);
    expect(distanceDecay(3)).toBeCloseTo(0.5, 5);
    expect(distanceDecay(30)).toBeLessThan(0.01);
    expect(distanceDecay(null)).toBe(0.5);
    expect(recencyScore(now, now)).toBe(1);
    expect(recencyScore(new Date(now.getTime() - 45 * 86_400_000), now)).toBeCloseTo(0.5, 5);
    expect(recencyScore(null, now)).toBe(0);
  });

  it('ranks closer, better-rated, fresher venues higher', () => {
    const near = venue({ id: 'near' });
    const far = venue({ id: 'far', lat: 36.8, lng: 10.18 }); // ~15 km
    const bad = venue({ id: 'bad', avgRating: 2, reviewCount: 80 });
    const stale = venue({ id: 'stale', menuUpdatedAt: new Date('2024-01-01T00:00:00Z') });
    const ranked = rankVenues([far, bad, stale, near], { origin, now });
    expect(ranked[0]?.venue.id).toBe('near');
    expect(ranked.map((r) => r.venue.id).indexOf('near')).toBeLessThan(
      ranked.map((r) => r.venue.id).indexOf('far'),
    );
    const s = scoreVenue(near, { origin, now });
    expect(s.score).toBeGreaterThan(scoreVenue(bad, { origin, now }).score);
    expect(s.score).toBeGreaterThan(scoreVenue(stale, { origin, now }).score);
    expect(s.distanceKm).toBe(0);
  });

  it('a 5.0 venue with 1 review does not outrank a 4.6 venue with 200 reviews', () => {
    const newcomer = venue({ id: 'new', avgRating: 5, reviewCount: 1 });
    const established = venue({ id: 'est', avgRating: 4.6, reviewCount: 200 });
    expect(rankVenues([newcomer, established], { origin, now })[0]?.venue.id).toBe('est');
  });

  it('filters by query and is deterministic (ties: plan priority, then id)', () => {
    const a = venue({ id: 'a', name: 'Pizza Roma' });
    const b = venue({ id: 'b', name: 'Le Brunch' });
    const c = venue({ id: 'c', name: 'Pizza Napoli' });
    const ranked = rankVenues([c, b, a], { query: 'pizza', origin, now });
    expect(ranked.map((r) => r.venue.id)).toEqual(['a', 'c']);
    const pro = venue({ id: 'z', name: 'Pizza Roma', planPriority: 1 });
    expect(
      rankVenues([a, pro], { query: 'pizza roma', origin, now }).map((r) => r.venue.id),
    ).toEqual(['z', 'a']);
    const input = [c, b, a, pro];
    expect(rankVenues(input, { origin, now })).toEqual(
      rankVenues([...input].reverse(), { origin, now }),
    );
  });

  it('pins top_search boosts on top (max 2) and flags them sponsored', () => {
    const organic = venue({ id: 'organic', avgRating: 4.9, reviewCount: 300 });
    const b1 = venue({ id: 'b1', avgRating: 3, reviewCount: 5, hasTopSearchBoost: true });
    const b2 = venue({ id: 'b2', avgRating: 3.5, reviewCount: 5, hasTopSearchBoost: true });
    const b3 = venue({ id: 'b3', avgRating: 2.5, reviewCount: 5, hasTopSearchBoost: true });
    const ranked = rankVenues([organic, b3, b1, b2], { origin, now });
    expect(ranked.map((r) => r.venue.id)).toEqual(['b2', 'b1', 'organic', 'b3']);
    expect(ranked.map((r) => r.sponsored)).toEqual([true, true, false, false]);
    // boosted venues that do not match the query are not pinned
    const pizza = venue({ id: 'p', name: 'Pizza Roma' });
    const q = rankVenues([pizza, b1], { query: 'pizza', origin, now });
    expect(q.map((r) => r.venue.id)).toEqual(['p']);
    expect(
      rankVenues([organic, b1, b2], { origin, now, maxPinned: 1 }).filter((r) => r.sponsored),
    ).toHaveLength(1);
  });

  it('explicit sorts never pin sponsored venues', () => {
    const cheapFar = venue({ id: 'cheap', priceLevel: 1, lat: 36.8, lng: 10.18, avgRating: 3.9 });
    const pricyNear = venue({
      id: 'pricy',
      priceLevel: 4,
      avgRating: 4.8,
      reviewCount: 100,
      hasTopSearchBoost: true,
    });
    const list = [pricyNear, cheapFar];
    expect(sortVenues(list, 'distance', { origin, now }).map((r) => r.venue.id)).toEqual([
      'pricy',
      'cheap',
    ]);
    expect(sortVenues(list, 'price', { origin, now }).map((r) => r.venue.id)).toEqual([
      'cheap',
      'pricy',
    ]);
    expect(sortVenues(list, 'rating', { origin, now }).map((r) => r.venue.id)).toEqual([
      'pricy',
      'cheap',
    ]);
    expect(sortVenues(list, 'price', { origin, now }).some((r) => r.sponsored)).toBe(false);
    expect(sortVenues(list, 'recommended', { origin, now })[0]?.sponsored).toBe(true);
  });
});

describe('plan limits', () => {
  const { free, pro, premium } = DEFAULT_PLAN_LIMITS;

  it('free: 1 venue, 1 menu, 60 items, 7-day analytics, no ordering, branding', () => {
    expect(checkPlanLimit(free, 'venues', 0)).toEqual({ ok: true, remaining: 0 });
    expect(checkPlanLimit(free, 'venues', 1)).toMatchObject({
      ok: false,
      code: 'PLAN_LIMIT',
      resource: 'venues',
      limit: 1,
      current: 1,
    });
    expect(checkPlanLimit(free, 'menus', 1).ok).toBe(false);
    expect(checkPlanLimit(free, 'items', 59)).toEqual({ ok: true, remaining: 0 });
    expect(checkPlanLimit(free, 'items', 60).ok).toBe(false);
    expect(checkPlanLimit(free, 'items', 50, 11).ok).toBe(false);
    expect(checkPlanLimit(free, 'items', 50, 10).ok).toBe(true);
    expect(checkPlanLimit(free, 'staff', 0).ok).toBe(false);
    expect(hasFeature(free, 'ordering')).toBe(false);
    expect(hasFeature(free, 'events')).toBe(false);
    expect(hasFeature(free, 'noBranding')).toBe(false);
    expect(checkPlanFeature(free, 'ordering')).toMatchObject({
      ok: false,
      code: 'PLAN_FEATURE',
      feature: 'ordering',
    });
    expect(free.analyticsDays).toBe(7);
    expect(clampAnalyticsDays(free, 90)).toBe(7);
  });

  it('pro: 3 venues, unlimited menus and items, ordering, 90 days, no CSV export', () => {
    expect(checkPlanLimit(pro, 'venues', 2).ok).toBe(true);
    expect(checkPlanLimit(pro, 'venues', 3).ok).toBe(false);
    expect(checkPlanLimit(pro, 'items', 10_000)).toEqual({ ok: true, remaining: null });
    expect(checkPlanLimit(pro, 'menus', 50).ok).toBe(true);
    expect(checkPlanFeature(pro, 'ordering')).toEqual({ ok: true });
    expect(hasFeature(pro, 'events')).toBe(true);
    expect(hasFeature(pro, 'staff')).toBe(true);
    expect(hasFeature(pro, 'noBranding')).toBe(true);
    expect(hasFeature(pro, 'priorityListing')).toBe(true);
    expect(hasFeature(pro, 'csvExport')).toBe(false);
    expect(clampAnalyticsDays(pro, 90)).toBe(90);
    expect(pro.monthlyFreeFeaturedBoostDays).toBe(0);
  });

  it('premium: unlimited venues, CSV, free monthly boost, physical menu discount', () => {
    expect(checkPlanLimit(premium, 'venues', 500).ok).toBe(true);
    expect(hasFeature(premium, 'csvExport')).toBe(true);
    expect(premium.monthlyFreeFeaturedBoostDays).toBe(7);
    expect(premium.physicalMenuDiscountPercent).toBeGreaterThan(0);
    expect(premium.priority).toBeGreaterThan(pro.priority);
    expect(DEFAULT_PLAN_PRICES_MILLIMES).toEqual({ free: 0, pro: 39_000, premium: 89_000 });
  });

  it('resolvePlanLimits reads admin JSON defensively', () => {
    expect(resolvePlanLimits('free', null)).toEqual(free);
    const custom = resolvePlanLimits('free', {
      items: 100,
      venues: null,
      features: { ordering: true, bogus: true },
      analyticsDays: 'x',
    });
    expect(custom.items).toBe(100);
    expect(custom.venues).toBeNull();
    expect(custom.features.ordering).toBe(true);
    expect(custom.features.events).toBe(false);
    expect(custom.analyticsDays).toBe(7);
    expect(checkPlanLimit(custom, 'items', 99).ok).toBe(true);
  });
});

describe('boost cap', () => {
  const day = (n: number): Date => new Date(Date.UTC(2026, 5, n)); // June 2026
  const win = (
    from: number,
    to: number,
    status: BoostWindow['status'] = 'active',
  ): BoostWindow => ({
    startsAt: day(from),
    endsAt: day(to),
    status,
  });

  it('allows a boost while under the cap', () => {
    const existing = [win(1, 8), win(1, 8), win(3, 10), win(5, 12)];
    const res = checkBoostCap(existing, 5, day(6), 7);
    expect(res).toMatchObject({ ok: true, concurrent: 4, cap: 5 });
    expect(res.nextAvailableStart).toEqual(day(6));
  });

  it('refuses when the cap is full and gives the next available start date', () => {
    const existing = [win(1, 8), win(1, 8), win(3, 10), win(5, 12), win(6, 13)];
    const res = checkBoostCap(existing, 5, day(6), 7);
    expect(res.ok).toBe(false);
    expect(res.concurrent).toBe(5);
    expect(res.nextAvailableStart).toEqual(day(8)); // two boosts end on the 8th
    expect(nextAvailableStart(existing, 5, day(6), 7)).toEqual(day(8));
  });

  it('considers the whole requested duration, not just the start', () => {
    // free now, but full from the 10th to the 20th
    const existing = [win(10, 20), win(10, 20)];
    expect(checkBoostCap(existing, 2, day(1), 7).ok).toBe(true); // 1 → 8
    const res = checkBoostCap(existing, 2, day(5), 7); // 5 → 12 overlaps the full period
    expect(res.ok).toBe(false);
    expect(res.nextAvailableStart).toEqual(day(20));
  });

  it('ignores ended/cancelled boosts, counts pending payments, treats windows as half-open', () => {
    const existing = [win(1, 8, 'ended'), win(1, 8, 'cancelled'), win(1, 8, 'pending_payment')];
    expect(maxConcurrentBoosts(existing, day(2), day(5))).toBe(1);
    expect(checkBoostCap(existing, 1, day(2), 3).ok).toBe(false);
    expect(checkBoostCap(existing, 1, day(8), 3).ok).toBe(true); // starts exactly when the other ends
    expect(maxConcurrentBoosts([win(1, 5), win(5, 9)], day(1), day(9))).toBe(1);
    expect(() => nextAvailableStart([], 0, day(1), 3)).toThrow(RangeError);
  });

  it('shares the cap between a governorate and each of its neighborhoods', () => {
    const at = (scopeKey: string, from: number, to: number) => ({ ...win(from, to), scopeKey });
    const booked = [
      at('gov:tunis', 1, 8),
      at('hood:tunis:la marsa', 1, 10),
      at('hood:tunis:la marsa', 3, 6),
      at('hood:tunis:lac 1', 1, 8),
    ];
    const check = (scope: Parameters<typeof competingBoostGroups>[1], cap: number) =>
      checkBoostCapGroups(competingBoostGroups(booked, scope), cap, day(2), 3);
    const marsa = { kind: 'neighborhood', governorate: 'tunis', neighborhood: 'La Marsa' } as const;
    const gov = { kind: 'governorate', governorate: 'tunis' } as const;
    expect(check(marsa, 4)).toMatchObject({ ok: true, concurrent: 3 });
    expect(check(marsa, 3)).toMatchObject({ ok: false, concurrent: 3, nextAvailableStart: day(6) });
    expect(check({ ...marsa, neighborhood: 'Lac 1' }, 3)).toMatchObject({ ok: true, concurrent: 2 });
    // Governorate-wide = shown in every neighborhood: the fullest one decides, not the sum.
    expect(check(gov, 4)).toMatchObject({ ok: true, concurrent: 3 });
    expect(check(gov, 3)).toMatchObject({ ok: false, nextAvailableStart: day(6) });
    expect(competingBoostGroups([], gov)).toEqual([[]]);
    expect(checkBoostCapGroups([[]], 1, day(1), 3)).toMatchObject({ ok: true, concurrent: 0 });
  });

  it('isBoostLive, scopes and quotes', () => {
    expect(isBoostLive(win(1, 8), day(3))).toBe(true);
    expect(isBoostLive(win(1, 8), day(8))).toBe(false); // stops after it ends
    expect(isBoostLive(win(1, 8, 'pending_payment'), day(3))).toBe(false);

    const hood = { kind: 'neighborhood', governorate: 'tunis', neighborhood: 'La Marsa' } as const;
    const gov = { kind: 'governorate', governorate: 'tunis' } as const;
    expect(scopeCoversLocation(hood, { governorate: 'tunis', neighborhood: 'la marsa' })).toBe(
      true,
    );
    expect(scopeCoversLocation(hood, { governorate: 'tunis', neighborhood: 'Lac 2' })).toBe(false);
    expect(scopeCoversLocation(hood, { governorate: 'tunis' })).toBe(false);
    expect(scopeCoversLocation(gov, { governorate: 'tunis', neighborhood: 'Lac 2' })).toBe(true);
    expect(scopeCoversLocation(gov, { governorate: 'sousse' })).toBe(false);
    expect(areaScopeKey(hood)).toBe('hood:tunis:la marsa');
    expect(areaScopeKey(gov)).toBe('gov:tunis');

    const q = quoteBoost({ type: 'featured_home', scopeKind: 'neighborhood', durationDays: 7 });
    expect(q.priceMillimes).toBe(DEFAULT_BOOST_PRICING.prices.featured_home[7]);
    expect(Number.isInteger(q.perDayMillimes)).toBe(true);
    const g = quoteBoost({ type: 'featured_home', scopeKind: 'governorate', durationDays: 7 });
    expect(g.priceMillimes).toBe(72_500);
    expect(DEFAULT_BOOST_PRICING.caps.featured_home).toBe(5);

    expect(estimateReach(100, 7)).toEqual({ low: 550, high: 900 });
    expect(ctrPercent(34, 1000)).toBe(3.4);
    expect(ctrPercent(1, 0)).toBe(0);
  });
});
