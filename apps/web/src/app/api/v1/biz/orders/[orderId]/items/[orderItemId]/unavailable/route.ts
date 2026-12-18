import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { orderViewSchema } from '@/server/orders/dto';
import { markOrderItemUnavailable } from '@/server/orders/status';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Mark one order line unavailable: total recomputed, item marked sold out, customer notified',
  tags: ['biz', 'orders'],
  auth: 'user',
  params: z.object({ orderId: idSchema, orderItemId: idSchema }),
  body: z.object({
    /** Also mark the menu item sold out today (default true). */
    soldOut: z.boolean().default(true),
  }),
  response: orderViewSchema,
  handler: ({ auth, params, body, now }) =>
    markOrderItemUnavailable(auth, params.orderId, params.orderItemId, now, { soldOut: body.soldOut }),
});
