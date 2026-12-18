import { paginationQuerySchema } from '@ordery/shared';
import { z } from 'zod';
import { authorize, route } from '@/server/api';
import { moderationQueue } from '@/server/admin/moderation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Moderation queue: open (reported or auto-flagged), reported, flagged, hidden or all reviews',
  tags: ['admin'],
  auth: 'admin',
  query: paginationQuerySchema.extend({
    filter: z.enum(['open', 'reported', 'flagged', 'hidden', 'all']).default('open'),
    q: z.string().trim().max(80).optional(),
  }),
  handler: async ({ auth, query }) => {
    authorize(auth, 'review:moderate');
    return moderationQueue(query);
  },
});
