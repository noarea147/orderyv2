import { prisma } from '@ordery/db';
import { bannerStatusSchema } from '@ordery/shared';
import { z } from 'zod';
import { authorize, route } from '@/server/api';
import { listBannersForReview } from '@/server/boosts/banners';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Sponsored banners by status (default: pending review, oldest first)',
  tags: ['admin'],
  auth: 'admin',
  query: z.object({ status: bannerStatusSchema.default('pending_review') }),
  handler: async ({ auth, query, now }) => {
    authorize(auth, 'banner:approve');
    const [items, counts] = await Promise.all([
      listBannersForReview(now, query.status),
      prisma.banner.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);
    return { items, counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])) };
  },
});
