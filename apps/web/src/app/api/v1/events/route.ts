import { eventListQuerySchema } from '@ordery/shared';
import { RATE_LIMITS, route } from '@/server/api';
import { requestSource } from '@/server/public/context';
import { listEvents } from '@/server/public/events';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Events nearby / this week',
  description:
    'Default window: now → end of the local week (at least 3 days). Recurring events (RRULE) appear once with ' +
    'their next occurrence in the window. Live `event_highlight` boosts for the area come first (`sponsored`). ' +
    'Without lat/lng/governorate/neighborhood the whole country is listed; default radius 15 km.',
  tags: ['public', 'events'],
  auth: 'public',
  query: eventListQuerySchema,
  rateLimit: RATE_LIMITS.search,
  handler: ({ query, now, request }) => listEvents(query, { now, source: requestSource(request) }),
});
