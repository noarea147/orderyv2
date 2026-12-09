/**
 * Search ranking. Pure, deterministic functions over plain objects.
 * recommended score = text relevance + distance decay + Bayesian rating + menu recency,
 * with `top_search` boosts pinned on top (max 2, always flagged `sponsored`).
 */
import { TOP_SEARCH_MAX_PINNED, type VenueSort } from './constants/domain';
import { haversineKm, type LatLng } from './geo';
import { normalizeText, tokenize } from './text';

export interface RankableVenue {
  id: string;
  name: string;
  neighborhood?: string | null;
  city?: string | null;
  /** Venue type codes or labels; matched as text. */
  types?: readonly string[];
  /** Item names (any language) used for item search ("matcha", "ojja"). */
  itemNames?: readonly string[];
  lat: number;
  lng: number;
  avgRating: number;
  reviewCount: number;
  menuUpdatedAt?: Date | string | null;
  priceLevel?: number | null;
  /** True when the venue has an active `top_search` boost matching the searched area/category. */
  hasTopSearchBoost?: boolean;
  /** Paid plans win ties ("priority listing tiebreak"): 0 = free, 1 = pro, 2 = premium. */
  planPriority?: number;
}

export interface RankingWeights {
  relevance: number;
  distance: number;
  rating: number;
  recency: number;
}

export const DEFAULT_RANKING_WEIGHTS: RankingWeights = {
  relevance: 0.4,
  distance: 0.25,
  rating: 0.25,
  recency: 0.1,
};

/** Bayesian prior: a venue with no reviews is treated as `priorMean` backed by `priorWeight` virtual reviews. */
export const RATING_PRIOR_MEAN = 3.8;
export const RATING_PRIOR_WEIGHT = 8;
export const DISTANCE_HALF_LIFE_KM = 3;
export const RECENCY_HALF_LIFE_DAYS = 45;

export interface RankingContext {
  query?: string | null;
  origin?: LatLng | null;
  now?: Date;
  weights?: Partial<RankingWeights>;
  maxPinned?: number;
}

export interface ScoreComponents {
  relevance: number;
  distance: number;
  rating: number;
  recency: number;
}

export interface RankedVenue<T extends RankableVenue = RankableVenue> {
  venue: T;
  score: number;
  components: ScoreComponents;
  distanceKm: number | null;
  /** True for pinned `top_search` boosts — the UI must label them "Sponsorisé". */
  sponsored: boolean;
}

/** Bayesian average rating: pulls venues with few reviews towards the prior mean. */
export function bayesianAverage(
  avgRating: number,
  reviewCount: number,
  priorMean: number = RATING_PRIOR_MEAN,
  priorWeight: number = RATING_PRIOR_WEIGHT,
): number {
  const n = Math.max(0, reviewCount);
  if (n + priorWeight === 0) return priorMean;
  return (priorWeight * priorMean + n * avgRating) / (priorWeight + n);
}

function matchField(queryNorm: string, queryTokens: readonly string[], field: string): number {
  const norm = normalizeText(field);
  if (!norm) return 0;
  if (norm === queryNorm) return 1;
  if (norm.startsWith(queryNorm)) return 0.9;
  if (norm.includes(queryNorm)) return 0.75;
  if (queryTokens.length === 0) return 0;
  const fieldTokens = tokenize(field);
  let hits = 0;
  for (const qt of queryTokens) {
    if (fieldTokens.some((ft) => ft === qt || (qt.length >= 2 && ft.startsWith(qt)))) hits += 1;
  }
  return (hits / queryTokens.length) * 0.6;
}

/**
 * Text relevance in [0, 1]. Venue name weighs most, then item names, then neighborhood/city/types.
 * An empty query returns 1 for every venue (no text filtering).
 */
export function textRelevance(query: string | null | undefined, venue: RankableVenue): number {
  const q = normalizeText(query ?? '');
  if (!q) return 1;
  const tokens = tokenize(q);
  const name = matchField(q, tokens, venue.name);
  let item = 0;
  for (const it of venue.itemNames ?? []) {
    const m = matchField(q, tokens, it);
    if (m > item) item = m;
  }
  let place = 0;
  for (const f of [venue.neighborhood, venue.city, ...(venue.types ?? [])]) {
    if (!f) continue;
    const m = matchField(q, tokens, f.replace(/_/g, ' '));
    if (m > place) place = m;
  }
  return Math.max(name, item * 0.85, place * 0.7);
}

/** 1 at 0 km, 0.5 at `halfLifeKm`, tends to 0. Unknown distance → neutral 0.5. */
export function distanceDecay(
  distanceKm: number | null | undefined,
  halfLifeKm: number = DISTANCE_HALF_LIFE_KM,
): number {
  if (distanceKm == null || !Number.isFinite(distanceKm)) return 0.5;
  return Math.pow(0.5, Math.max(0, distanceKm) / halfLifeKm);
}

/** 1 for a menu updated now, 0.5 after `halfLifeDays`. Unknown → 0. */
export function recencyScore(
  menuUpdatedAt: Date | string | null | undefined,
  now: Date = new Date(),
  halfLifeDays: number = RECENCY_HALF_LIFE_DAYS,
): number {
  if (!menuUpdatedAt) return 0;
  const t = typeof menuUpdatedAt === 'string' ? Date.parse(menuUpdatedAt) : menuUpdatedAt.getTime();
  if (!Number.isFinite(t)) return 0;
  const days = Math.max(0, (now.getTime() - t) / 86_400_000);
  return Math.pow(0.5, days / halfLifeDays);
}

export function scoreVenue<T extends RankableVenue>(
  venue: T,
  ctx: RankingContext = {},
): RankedVenue<T> {
  const weights = { ...DEFAULT_RANKING_WEIGHTS, ...ctx.weights };
  const distanceKm = ctx.origin ? haversineKm(ctx.origin, venue) : null;
  const components: ScoreComponents = {
    relevance: textRelevance(ctx.query, venue),
    distance: distanceDecay(distanceKm),
    rating: bayesianAverage(venue.avgRating, venue.reviewCount) / 5,
    recency: recencyScore(venue.menuUpdatedAt, ctx.now ?? new Date()),
  };
  const score =
    weights.relevance * components.relevance +
    weights.distance * components.distance +
    weights.rating * components.rating +
    weights.recency * components.recency;
  return { venue, score, components, distanceKm, sponsored: false };
}

function compareRanked(a: RankedVenue, b: RankedVenue): number {
  if (b.score !== a.score) return b.score - a.score;
  const pa = a.venue.planPriority ?? 0;
  const pb = b.venue.planPriority ?? 0;
  if (pb !== pa) return pb - pa;
  return a.venue.id < b.venue.id ? -1 : a.venue.id > b.venue.id ? 1 : 0;
}

/**
 * Recommended ranking. When a query is present, venues with zero relevance are dropped.
 * Up to `maxPinned` (default 2) boosted venues are pinned first, in score order, flagged `sponsored`;
 * other boosted venues keep their organic position.
 */
export function rankVenues<T extends RankableVenue>(
  venues: readonly T[],
  ctx: RankingContext = {},
): RankedVenue<T>[] {
  const hasQuery = normalizeText(ctx.query ?? '').length > 0;
  const scored = venues
    .map((v) => scoreVenue(v, ctx))
    .filter((r) => !hasQuery || r.components.relevance > 0)
    .sort(compareRanked);
  const maxPinned = ctx.maxPinned ?? TOP_SEARCH_MAX_PINNED;
  const pinned: RankedVenue<T>[] = [];
  const rest: RankedVenue<T>[] = [];
  for (const r of scored) {
    if (r.venue.hasTopSearchBoost && pinned.length < maxPinned)
      pinned.push({ ...r, sponsored: true });
    else rest.push(r);
  }
  return [...pinned, ...rest];
}

/**
 * Sorts by an explicit criterion. `recommended` delegates to {@link rankVenues} (with pinning);
 * the other sorts never pin sponsored venues.
 */
export function sortVenues<T extends RankableVenue>(
  venues: readonly T[],
  sort: VenueSort,
  ctx: RankingContext = {},
): RankedVenue<T>[] {
  if (sort === 'recommended') return rankVenues(venues, ctx);
  const hasQuery = normalizeText(ctx.query ?? '').length > 0;
  const scored = venues
    .map((v) => scoreVenue(v, ctx))
    .filter((r) => !hasQuery || r.components.relevance > 0);
  const byId = (a: RankedVenue, b: RankedVenue): number =>
    a.venue.id < b.venue.id ? -1 : a.venue.id > b.venue.id ? 1 : 0;
  if (sort === 'distance') {
    return scored.sort(
      (a, b) =>
        (a.distanceKm ?? Number.POSITIVE_INFINITY) - (b.distanceKm ?? Number.POSITIVE_INFINITY) ||
        byId(a, b),
    );
  }
  if (sort === 'rating') {
    return scored.sort((a, b) => b.components.rating - a.components.rating || byId(a, b));
  }
  // price: cheapest first, unknown price level last
  return scored.sort(
    (a, b) => (a.venue.priceLevel ?? 99) - (b.venue.priceLevel ?? 99) || compareRanked(a, b),
  );
}
