/** Server side of `/explore` and the listing pages: tolerant query parsing + direct search calls. */
import { venueSearchQuerySchema, type Locale, type VenueSearchQuery } from '@ordery/shared';
import { searchVenues, type VenueSearchResult } from '@/server/public/search';
import type { ExploreParams } from '@/components/web/explore/params';

/**
 * Parses the explore URL state. Invalid values (hand-edited URLs, old links) are dropped one by one
 * instead of failing the whole page.
 */
export function parseExploreQuery(params: ExploreParams, limit = 30): VenueSearchQuery {
  const input: Record<string, string | number> = { ...params, limit };
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const parsed = venueSearchQuerySchema.safeParse(input);
    if (parsed.success) return parsed.data;
    const bad = Object.keys(parsed.error.flatten().fieldErrors);
    if (bad.length === 0) break;
    for (const key of bad) delete input[key];
  }
  return venueSearchQuerySchema.parse({ limit });
}

export type SerializableSearchResult = Pick<VenueSearchResult, 'items' | 'nextCursor' | 'total' | 'banner'> & {
  area: { governorate: string | null; neighborhood: string | null };
};

export async function runSearch(
  query: VenueSearchQuery,
  opts: { locale: Locale; now: Date; withBanner?: boolean },
): Promise<SerializableSearchResult> {
  const result = await searchVenues(query, { locale: opts.locale, now: opts.now, source: 'web', withBanner: opts.withBanner });
  return {
    items: result.items,
    nextCursor: result.nextCursor,
    total: result.total,
    banner: result.banner,
    area: { governorate: result.area.governorate, neighborhood: result.area.neighborhood },
  };
}
