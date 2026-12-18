import { latSchema, lngSchema, queryNumber } from '@ordery/shared';
import { z } from 'zod';
import { RATE_LIMITS, route } from '@/server/api';
import { requestLocale } from '@/server/public/context';
import { suggest } from '@/server/public/suggest';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Search-as-you-type suggestions: venues, dishes / drinks and neighborhoods',
  tags: ['public'],
  auth: 'public',
  query: z.object({
    q: z.string().trim().min(1).max(80),
    lat: queryNumber(latSchema),
    lng: queryNumber(lngSchema),
  }),
  rateLimit: RATE_LIMITS.search,
  cacheControl: 'private, max-age=30',
  handler: ({ query, request, auth }) => suggest(query, requestLocale(request, auth)),
});
