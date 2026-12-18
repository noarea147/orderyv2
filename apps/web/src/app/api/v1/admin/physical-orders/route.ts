import { prisma, type Prisma } from '@ordery/db';
import {
  paginationQuerySchema,
  paymentStatusSchema,
  physicalMenuStatusSchema,
} from '@ordery/shared';
import { z } from 'zod';
import { authorize, paginate, prismaCursor, route } from '@/server/api';
import { ORDER_INCLUDE, toOrderView } from '@/server/physical-menu/orders';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary:
    'Fulfilment queue of physical menu orders and refill kits (filters: status, payment status, kind, search by venue / order id)',
  tags: ['admin:physical-menu'],
  auth: 'admin',
  query: paginationQuerySchema.extend({
    status: physicalMenuStatusSchema.optional(),
    paymentStatus: paymentStatusSchema.optional(),
    kind: z.enum(['menu', 'refill_kit']).optional(),
    q: z.string().trim().max(80).optional(),
    /** Default: hide drafts (owners still editing). */
    includeDrafts: z.enum(['0', '1']).optional(),
  }),
  handler: async ({ auth, query }) => {
    authorize(auth, 'physical_menu:fulfil');
    const where: Prisma.PhysicalMenuOrderWhereInput = {
      ...(query.status
        ? { status: query.status }
        : query.includeDrafts === '1'
          ? {}
          : { status: { notIn: ['draft', 'proof_ready'] } }),
      ...(query.paymentStatus ? { paymentStatus: query.paymentStatus } : {}),
      ...(query.kind ? { kind: query.kind } : {}),
      ...(query.q
        ? {
            OR: [
              { id: { contains: query.q, mode: 'insensitive' } },
              { venue: { name: { contains: query.q, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
    const [rows, counts] = await Promise.all([
      prisma.physicalMenuOrder.findMany({
        where,
        include: ORDER_INCLUDE,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: query.limit + 1,
        ...prismaCursor(query.cursor),
      }),
      prisma.physicalMenuOrder.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);
    const page = paginate(rows, query.limit, (row) => row.id);
    return {
      items: page.items.map((r) => toOrderView(r)),
      nextCursor: page.nextCursor,
      countsByStatus: Object.fromEntries(counts.map((c) => [c.status, c._count._all])),
    };
  },
});
