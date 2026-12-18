import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { orderViewSchema } from '@/server/orders/dto';
import { markOrderPaid } from '@/server/orders/status';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Confirm that a cash order was paid at the counter',
  tags: ['biz', 'orders'],
  auth: 'user',
  params: z.object({ orderId: idSchema }),
  response: orderViewSchema,
  handler: ({ auth, params }) => markOrderPaid(auth, params.orderId),
});
