import { prisma, type Prisma } from '@ordery/db';
import { bizReviewListQuerySchema, idSchema, reviewStatusSchema } from '@ordery/shared';
import { z } from 'zod';
import { paginate, prismaCursor, requireVenueAccess, route } from '@/server/api';
import { reviewInclude, toBizReviewDto } from '@/server/biz/reviews';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Reviews of the venue (newest first), filters: rating, replied=true|false, status',
  tags: ['biz:reviews'],
  auth: 'user',
  params: z.object({ venueId: idSchema }),
  query: bizReviewListQuerySchema.extend({ status: reviewStatusSchema.optional() }),
  handler: async ({ auth, params, query }) => {
    await requireVenueAccess(auth, params.venueId, 'review:reply');
    const where: Prisma.ReviewWhereInput = {
      venueId: params.venueId,
      ...(query.rating ? { rating: query.rating } : {}),
      ...(query.replied === true ? { reply: { isNot: null } } : {}),
      ...(query.replied === false ? { reply: { is: null } } : {}),
      ...(query.status ? { status: query.status } : {}),
    };
    const rows = await prisma.review.findMany({
      where,
      include: reviewInclude,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      ...prismaCursor(query.cursor),
    });
    const page = paginate(rows, query.limit, (r) => r.id);
    return { items: page.items.map(toBizReviewDto), nextCursor: page.nextCursor };
  },
});
