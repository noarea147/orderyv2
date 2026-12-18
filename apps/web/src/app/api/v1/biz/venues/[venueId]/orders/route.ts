import { idSchema, orderHistoryQuerySchema, orderCreateSchema } from '@ordery/shared';
import { z } from 'zod';
import { audit, requireVenueAccess, route } from '@/server/api';
import { requestOrigin } from '@/server/http';
import { createOrder } from '@/server/orders/create';
import { loadHistory } from '@/server/orders/board';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Enter a cash ticket for a table or a counter customer',
  tags: ['biz', 'orders'],
  auth: 'user',
  params: z.object({ venueId: idSchema }),
  body: orderCreateSchema.and(z.object({
    paymentMethod: z.literal('cash'),
    idempotencyKey: z.string().trim().min(8).max(80),
  })),
  status: 201,
  handler: async ({ auth, params, body, now, request }) => {
    await requireVenueAccess(auth, params.venueId, 'order:update_status');
    const { order, created } = await createOrder({ ...body, venueId: params.venueId }, {
      auth, now, origin: requestOrigin(request), staffEntry: true,
    });
    if (created) await audit(auth, 'order.staff_created', 'order', order.id, { venueId: params.venueId });
    return { id: order.id, number: order.number };
  },
});

export const GET = route({
  summary: 'Order history of a venue (filters: status csv, type, from/to local dates, tableId)',
  tags: ['biz', 'orders'],
  auth: 'user',
  params: z.object({ venueId: idSchema }),
  query: orderHistoryQuerySchema,
  handler: async ({ auth, params, query }) => {
    const venue = await requireVenueAccess(auth, params.venueId, 'order:history');
    return loadHistory(venue.id, query);
  },
});
