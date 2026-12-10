import type { VenueSearchParams } from '@/api/endpoints';

export type Sort = 'recommended' | 'distance' | 'rating' | 'price';

export interface SearchFilters {
  q: string;
  openNow: boolean;
  radiusKm: number | null;
  priceLevel: number[];
  minRating: number | null;
  types: string[];
  amenities: string[];
  sort: Sort;
}

export const DEFAULT_FILTERS: SearchFilters = {
  q: '',
  openNow: false,
  radiusKm: null,
  priceLevel: [],
  minRating: null,
  types: [],
  amenities: [],
  sort: 'recommended',
};

export const RADIUS_CHOICES = [1, 3, 5, 10, 25] as const;
export const RATING_CHOICES = [3, 3.5, 4, 4.5] as const;

function csv(v: string | string[] | undefined): string[] {
  if (!v) return [];
  const s = Array.isArray(v) ? v.join(',') : v;
  return s.split(',').map((x) => x.trim()).filter(Boolean);
}

/** Route params (`/search?types=cafe&openNow=1`) → filters. */
export function filtersFromParams(p: Record<string, string | string[] | undefined>): SearchFilters {
  const sort = typeof p.sort === 'string' && ['recommended', 'distance', 'rating', 'price'].includes(p.sort) ? (p.sort as Sort) : 'recommended';
  return {
    ...DEFAULT_FILTERS,
    q: typeof p.q === 'string' ? p.q : '',
    openNow: p.openNow === '1' || p.openNow === 'true',
    types: csv(p.types),
    amenities: csv(p.amenities),
    priceLevel: csv(p.priceLevel).map(Number).filter((n) => n >= 1 && n <= 4),
    minRating: typeof p.minRating === 'string' ? Number(p.minRating) || null : null,
    sort,
  };
}

/** Number of active filters (badge on the Filters button; text and sort excluded). */
export function activeFilterCount(f: SearchFilters): number {
  return (
    (f.openNow ? 1 : 0) +
    (f.radiusKm ? 1 : 0) +
    (f.priceLevel.length ? 1 : 0) +
    (f.minRating ? 1 : 0) +
    f.types.length +
    f.amenities.length
  );
}

/** Filters + location → `GET /venues` params. With a radius we search around the user. */
export function toSearchParams(
  f: SearchFilters,
  loc: { lat?: number; lng?: number; governorate?: string; neighborhood?: string },
): VenueSearchParams {
  const base: VenueSearchParams = {
    q: f.q.trim() || undefined,
    openNow: f.openNow || undefined,
    priceLevel: f.priceLevel.length ? f.priceLevel : undefined,
    minRating: f.minRating ?? undefined,
    types: f.types.length ? f.types : undefined,
    amenities: f.amenities.length ? f.amenities : undefined,
    sort: f.sort,
    lat: loc.lat,
    lng: loc.lng,
    limit: 20,
  };
  if (f.radiusKm && loc.lat !== undefined) return { ...base, radius: f.radiusKm };
  // Text search covers all of Tunisia unless an area or radius narrows it.
  if (!loc.governorate && loc.lat !== undefined && !f.q.trim()) return { ...base, radius: 25 };
  return { ...base, governorate: loc.governorate, neighborhood: loc.neighborhood, radius: loc.governorate ? undefined : 100 };
}

export function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}
