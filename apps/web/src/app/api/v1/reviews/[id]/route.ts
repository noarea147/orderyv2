import { idSchema, reviewUpsertSchema } from '@ordery/shared';
import { z } from 'zod';
import { RATE_LIMITS, route } from '@/server/api';
import { requestLocale } from '@/server/public/context';
import { deleteReview, getReview, updateReview } from '@/server/public/reviews';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ id: idSchema });

export const GET = route({
  summary: 'One review (visible ones, or my own whatever its status)',
  tags: ['reviews'],
  auth: 'public',
  params,
  handler: ({ params, auth, request }) => getReview(params.id, auth, requestLocale(request, auth)),
});

export const PATCH = route({
  summary: 'Edit my review (full replacement of rating, sub-ratings, text, photos, visit date)',
  tags: ['customer', 'reviews'],
  auth: 'user',
  params,
  body: reviewUpsertSchema,
  rateLimit: RATE_LIMITS.reviews,
  handler: ({ params, auth, body, now, request }) =>
    updateReview(auth, params.id, body, { now, locale: requestLocale(request, auth) }),
});

export const DELETE = route({
  summary: 'Delete my review',
  tags: ['customer', 'reviews'],
  auth: 'user',
  params,
  handler: async ({ params, auth }) => {
    await deleteReview(auth, params.id);
  },
});
