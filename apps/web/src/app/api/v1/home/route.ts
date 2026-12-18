import { homeFeedSchema, homeQuerySchema } from '@ordery/shared';
import { RATE_LIMITS, route } from '@/server/api';
import { requestLocale, requestSource } from '@/server/public/context';
import { homeFeed } from '@/server/public/home';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Home feed for a location (coarse lat/lng) or an area',
  description:
    'banner (sponsored home_top banner), featured (featured_home boosts, all sponsored), openNow, eventsThisWeek ' +
    '(event_highlight first), topRated (Bayesian), newVenues. Sponsored items served are counted as impressions.',
  tags: ['public'],
  auth: 'public',
  query: homeQuerySchema,
  response: homeFeedSchema,
  rateLimit: RATE_LIMITS.search,
  handler: ({ query, now, request, auth }) =>
    homeFeed(query, { now, locale: requestLocale(request, auth), source: requestSource(request) }),
});
