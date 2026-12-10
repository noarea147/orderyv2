/**
 * URL state of `/explore` (shared by the server page and the client UI). Every filter lives in the
 * query string so results are shareable and the back button works:
 * `q, types, amenities, openNow, priceLevel, minRating, sort, lat, lng, radius, bbox, governorate, neighborhood`.
 */
export const EXPLORE_KEYS = [
  'q',
  'types',
  'amenities',
  'openNow',
  'priceLevel',
  'minRating',
  'sort',
  'lat',
  'lng',
  'radius',
  'bbox',
  'governorate',
  'neighborhood',
] as const;

export type ExploreKey = (typeof EXPLORE_KEYS)[number];
export type ExploreParams = Partial<Record<ExploreKey, string>>;

/** Keeps the known keys, joins repeated values with commas and drops empty ones. */
export function normalizeExploreParams(
  input: Record<string, string | string[] | undefined> | URLSearchParams,
): ExploreParams {
  const get = (key: string): string | undefined => {
    if (input instanceof URLSearchParams) {
      const all = input.getAll(key);
      return all.length ? all.join(',') : undefined;
    }
    const value = input[key];
    return Array.isArray(value) ? value.join(',') : value;
  };
  const out: ExploreParams = {};
  for (const key of EXPLORE_KEYS) {
    const value = get(key)?.trim();
    if (value) out[key] = value;
  }
  return out;
}

export function exploreQueryString(params: ExploreParams): string {
  const search = new URLSearchParams();
  for (const key of EXPLORE_KEYS) {
    const value = params[key];
    if (value) search.set(key, value);
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

export function csvValues(value: string | undefined): string[] {
  return value ? value.split(',').filter(Boolean) : [];
}

/** Adds or removes `item` from a comma-separated list. */
export function toggleCsv(value: string | undefined, item: string): string | undefined {
  const list = csvValues(value);
  const next = list.includes(item) ? list.filter((v) => v !== item) : [...list, item];
  return next.length ? next.join(',') : undefined;
}

/** Number of active filters (for the mobile "Filters (3)" button). */
export function activeFilterCount(params: ExploreParams): number {
  let count = 0;
  if (params.openNow === 'true') count += 1;
  count += csvValues(params.types).length;
  count += csvValues(params.amenities).length;
  if (params.priceLevel) count += 1;
  if (params.minRating) count += 1;
  if (params.governorate || params.neighborhood) count += 1;
  return count;
}
