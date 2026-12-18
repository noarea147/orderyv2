import { adminReviewModerationSchema, idSchema } from '@ordery/shared';
import { z } from 'zod';
import { authorize, route } from '@/server/api';
import { moderateReview } from '@/server/admin/moderation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Moderate a review: hide, restore (visible) or dismiss its reports. Open reports are resolved; the venue rating is recomputed.',
  tags: ['admin'],
  auth: 'admin',
  params: z.object({ reviewId: idSchema }),
  body: adminReviewModerationSchema,
  handler: async ({ auth, params, body, now }) => {
    authorize(auth, 'review:moderate');
    return moderateReview(params.reviewId, body, { actor: auth, now });
  },
});
