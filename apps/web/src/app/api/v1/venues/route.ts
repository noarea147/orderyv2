import { venueSearchQuerySchema } from '@ordery/shared';
import { RATE_LIMITS, route } from '@/server/api';
import { requestLocale, requestSource } from '@/server/public/context';
import { searchVenues } from '@/server/public/search';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Search venues (list or map viewport)',
  description:
    'Text search over venue names, neighborhoods and menu items, filters, open-now (Africa/Tunis), ' +
    'recommended ranking with up to 2 `top_search` boosts pinned (`sponsored: true`). `bbox` = ' +
    '`minLat,minLng,maxLat,maxLng` for "Search this area" (cards carry `highlightedPin` for `map_pin` boosts). ' +
    'The first page of a list search also carries the sponsored `search_inline` `banner` of the area (or null). ' +
    'Optional `locale` (fr|ar|en) for matched item names, `source` (app|web|qr) for analytics.',
  tags: ['public'],
  auth: 'public',
  query: venueSearchQuerySchema,
  rateLimit: RATE_LIMITS.search,
  handler: ({ query, request, auth, now }) =>
    searchVenues(query, {
      now,
      locale: requestLocale(request, auth),
      source: requestSource(request),
      withBanner: true,
    }),
});
