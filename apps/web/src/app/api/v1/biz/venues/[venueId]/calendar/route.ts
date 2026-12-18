import { addDaysToLocalDate, idSchema, localDateSchema, toLocalDate } from '@ordery/shared';
import { z } from 'zod';
import { ApiError, requireVenueAccess, route } from '@/server/api';
import { calendarFeed } from '@/server/biz/hours';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary:
    'Calendar feed (month/week view): special days, Ramadan days and event occurrences between two local dates (max 92 days)',
  tags: ['biz:hours'],
  auth: 'user',
  params: z.object({ venueId: idSchema }),
  query: z.object({ from: localDateSchema.optional(), to: localDateSchema.optional() }),
  handler: async ({ auth, params, query, now }) => {
    await requireVenueAccess(auth, params.venueId, 'venue:read_private');
    const from = query.from ?? toLocalDate(now);
    const to = query.to ?? addDaysToLocalDate(from, 41);
    const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
    if (days < 0 || days > 92) {
      throw new ApiError('VALIDATION_ERROR', 'The range must be 0–92 days', {
        details: { reason: 'invalid_range' },
      });
    }
    return calendarFeed(params.venueId, from, to);
  },
});
