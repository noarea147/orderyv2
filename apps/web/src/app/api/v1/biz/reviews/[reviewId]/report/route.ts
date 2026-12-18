import { prisma } from '@ordery/db';
import { idSchema, reviewReportSchema } from '@ordery/shared';
import { z } from 'zod';
import { ApiError, audit, route } from '@/server/api';
import { requireAccessTo } from '@/server/biz/common';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Report a review to the Ordery moderators (fake, offensive, not a customer…)',
  tags: ['biz:reviews'],
  auth: 'user',
  params: z.object({ reviewId: idSchema }),
  body: reviewReportSchema,
  status: 201,
  rateLimit: { limit: 20, windowSec: 3600 },
  handler: async ({ auth, params, body, user, now }) => {
    await requireAccessTo(auth, 'review', params.reviewId, 'review:report_as_venue');
    const already = await prisma.reviewReport.findFirst({
      where: { reviewId: params.reviewId, byVenue: true, resolvedAt: null },
    });
    if (already)
      throw new ApiError('CONFLICT', 'This review is already reported', {
        details: { reportId: already.id },
      });
    const report = await prisma.reviewReport.create({
      data: {
        reviewId: params.reviewId,
        reporterId: user.id,
        reason: body.reason,
        byVenue: true,
        createdAt: now,
      },
    });
    await audit(auth, 'review.report', 'review', params.reviewId, { reason: body.reason });
    return {
      id: report.id,
      reviewId: report.reviewId,
      reason: report.reason,
      createdAt: report.createdAt,
    };
  },
});
