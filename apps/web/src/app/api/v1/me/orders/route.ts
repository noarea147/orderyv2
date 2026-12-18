import { prisma } from '@ordery/db';
import { paginationQuerySchema } from '@ordery/shared';
import { paginate, prismaCursor, route } from '@/server/api';
import { ORDER_INCLUDE, toOrderDto } from '@/server/orders/dto';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'My orders, newest first (active ones on top of the first page)',
  tags: ['account', 'orders'],
  auth: 'user',
  query: paginationQuerySchema,
  handler: async ({ user, query }) => {
    const rows = await prisma.order.findMany({
      where: { userId: user.id },
      include: ORDER_INCLUDE,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      ...prismaCursor(query.cursor),
    });
    const page = paginate(rows, query.limit, (row) => row.id);
    return { items: page.items.map((row) => toOrderDto(row)), nextCursor: page.nextCursor };
  },
});
