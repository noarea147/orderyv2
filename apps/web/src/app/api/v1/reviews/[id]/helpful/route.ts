import { idSchema, reviewHelpfulSchema } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { setHelpful } from '@/server/public/reviews';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Mark (or unmark) a review as helpful',
  tags: ['customer', 'reviews'],
  auth: 'user',
  params: z.object({ id: idSchema }),
  body: reviewHelpfulSchema,
  rateLimit: { name: 'review-helpful', limit: 60, windowSec: 600, by: 'user' },
  handler: ({ params, auth, body }) => setHelpful(auth, params.id, body.helpful),
});
