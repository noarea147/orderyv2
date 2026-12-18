import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { requireVenueAccess, route } from '@/server/api';
import { reviewSummary } from '@/server/biz/reviews';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Rating summary, distribution, sub-ratings, 12-month trend and reply stats',
  tags: ['biz:reviews'],
  auth: 'user',
  params: z.object({ venueId: idSchema }),
  handler: async ({ auth, params, now }) => {
    await requireVenueAccess(auth, params.venueId, 'review:reply');
    return reviewSummary(params.venueId, now);
  },
});
