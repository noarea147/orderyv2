import { idSchema, reviewReportSchema } from '@ordery/shared';
import { z } from 'zod';
import { RATE_LIMITS, route } from '@/server/api';
import { reportReview } from '@/server/public/reviews';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Report a review to the moderators (3 open reports put it back in moderation)',
  tags: ['customer', 'reviews'],
  auth: 'user',
  params: z.object({ id: idSchema }),
  body: reviewReportSchema,
  rateLimit: RATE_LIMITS.reviews,
  status: 201,
  handler: ({ params, auth, body, now }) => reportReview(auth, params.id, body.reason, now),
});
