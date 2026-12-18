import { prisma } from '@ordery/db';
import { containsProfanity, idSchema, reviewReplySchema } from '@ordery/shared';
import { z } from 'zod';
import { ApiError, RATE_LIMITS, audit, route } from '@/server/api';
import { requireAccessTo } from '@/server/biz/common';
import { notifyReviewReply, reviewInclude, toBizReviewDto } from '@/server/biz/reviews';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ reviewId: idSchema });

export const PUT = route({
  summary:
    'Create or edit the public reply to a review (one per review; the reviewer is notified the first time)',
  tags: ['biz:reviews'],
  auth: 'user',
  params,
  body: reviewReplySchema,
  rateLimit: RATE_LIMITS.reviews,
  handler: async ({ auth, params, body, user, now }) => {
    await requireAccessTo(auth, 'review', params.reviewId, 'review:reply');
    if (containsProfanity(body.text))
      throw new ApiError('PROFANITY', undefined, { details: { field: 'text' } });
    const existing = await prisma.reviewReply.findUnique({ where: { reviewId: params.reviewId } });
    if (existing) {
      await prisma.reviewReply.update({
        where: { reviewId: params.reviewId },
        data: { text: body.text, authorUserId: user.id },
      });
    } else {
      await prisma.reviewReply.create({
        data: { reviewId: params.reviewId, text: body.text, authorUserId: user.id, createdAt: now },
      });
    }
    await audit(
      auth,
      existing ? 'review_reply.update' : 'review_reply.create',
      'review',
      params.reviewId,
      { text: body.text },
    );
    if (!existing) await notifyReviewReply(params.reviewId);
    return toBizReviewDto(
      await prisma.review.findUniqueOrThrow({
        where: { id: params.reviewId },
        include: reviewInclude,
      }),
    );
  },
});

export const DELETE = route({
  summary: 'Remove the public reply',
  tags: ['biz:reviews'],
  auth: 'user',
  params,
  handler: async ({ auth, params }) => {
    await requireAccessTo(auth, 'review', params.reviewId, 'review:reply');
    await prisma.reviewReply.deleteMany({ where: { reviewId: params.reviewId } });
    await audit(auth, 'review_reply.delete', 'review', params.reviewId);
    return undefined;
  },
});
