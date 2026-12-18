import { idSchema, orderStatusUpdateSchema } from '@ordery/shared';
import { z } from 'zod';
import { requireVenueAccessVia, route } from '@/server/api';
import { loadOrder, orderViewSchema, paymentOf, toOrderDto } from '@/server/orders/dto';
import { updateOrderStatus } from '@/server/orders/status';
import { prisma } from '@ordery/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ orderId: idSchema });
const venueOf = (id: string) =>
  prisma.order.findUnique({ where: { id }, select: { venueId: true } }).then((o) => o?.venueId ?? null);

export const GET = route({
  summary: 'One order, staff view (customer phone, timings)',
  tags: ['biz', 'orders'],
  auth: 'user',
  params,
  response: orderViewSchema,
  handler: async ({ auth, params }) => {
    await requireVenueAccessVia(auth, 'order:board', () => venueOf(params.orderId));
    const order = await loadOrder(params.orderId);
    if (!order) return undefined;
    const payment = await paymentOf(order.id);
    return toOrderDto(order, { staff: true, paymentId: payment?.id ?? null });
  },
});

export const PATCH = route({
  summary: 'Change the status of an order (accept, reject with reason, preparing, ready, served, cancel)',
  description: 'Transitions follow `ORDER_STATUS_TRANSITIONS`; others → 409 INVALID_TRANSITION. Concurrent edits → 409 CONFLICT.',
  tags: ['biz', 'orders'],
  auth: 'user',
  params,
  body: orderStatusUpdateSchema,
  response: orderViewSchema,
  handler: ({ auth, params, body, now }) => updateOrderStatus(auth, params.orderId, body, now),
});
