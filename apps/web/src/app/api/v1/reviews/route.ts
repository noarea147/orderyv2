import { idSchema, reviewUpsertSchema } from '@ordery/shared';
import { RATE_LIMITS, route } from '@/server/api';
import { requestLocale } from '@/server/public/context';
import { createReview } from '@/server/public/reviews';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Write my review of a venue (one per venue; 409 with details.reviewId when it exists)',
  description:
    'Photos must come from `POST /uploads` (kind `review`). Profanity or more than 3 reviews in 10 minutes ' +
    '→ `status: flagged` (hidden until moderated) and `moderation: profanity|burst` in the response.',
  tags: ['customer', 'reviews'],
  auth: 'user',
  body: reviewUpsertSchema.extend({ venueId: idSchema }),
  rateLimit: RATE_LIMITS.reviews,
  status: 201,
  handler: ({ auth, body, now, request }) => {
    const { venueId, ...input } = body;
    return createReview(auth, venueId, input, { now, locale: requestLocale(request, auth) });
  },
});
