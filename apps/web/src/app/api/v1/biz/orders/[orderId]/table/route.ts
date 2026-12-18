import { prisma } from '@ordery/db';
import { idSchema, ORDER_ACTIVE_STATUSES } from '@ordery/shared';
import { z } from 'zod';
import { ApiError, audit, requireVenueAccess, route } from '@/server/api';
import { loadOrder, paymentOf, publishOrder, toOrderDto } from '@/server/orders/dto';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const PATCH = route({
  summary: 'Move an active dine-in ticket to another table in the same venue',
  tags: ['biz', 'orders'],
  auth: 'user',
  params: z.object({ orderId: idSchema }),
  body: z.object({ venueId: idSchema, from: idSchema, to: idSchema }),
  handler: async ({ auth, params, body }) => {
    const { venueId, from, to } = body;
    await requireVenueAccess(auth, venueId, 'order:update_status');
    const order = await prisma.$transaction(async (tx) => {
      const target = await tx.table.findFirst({ where: { id: to, venueId }, select: { id: true } });
      if (!target) throw new ApiError('NOT_FOUND', 'Table not found');
      const changed = await tx.order.updateMany({
        where: {
          id: params.orderId,
          venueId,
          type: 'dine_in',
          tableId: from,
          status: { in: [...ORDER_ACTIVE_STATUSES] },
          OR: [{ paymentMethod: 'cash' }, { paymentStatus: 'paid' }],
        },
        data: { tableId: to },
      });
      if (!changed.count) throw new ApiError('CONFLICT', 'Ticket moved or closed');
      return params.orderId;
    });
    const fresh = await loadOrder(order);
    if (!fresh) throw new ApiError('NOT_FOUND', 'Order not found');
    const payment = await paymentOf(order);
    publishOrder(fresh, 'updated', payment?.id);
    await audit(auth, 'order.table_moved', 'order', order, { from, to });
    return toOrderDto(fresh, { staff: true, paymentId: payment?.id });
  },
});
