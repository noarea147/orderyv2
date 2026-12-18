import { idSchema, physicalMenuPaySchema } from '@ordery/shared';
import { z } from 'zod';
import { RATE_LIMITS, route } from '@/server/api';
import { payOrder } from '@/server/physical-menu/orders';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary:
    'Shipping address + payment. Konnect: init the returned payment (POST /payments/:id/init) and redirect. Cash on delivery: confirmed at once, paid at delivery.',
  tags: ['biz:physical-menu'],
  auth: 'user',
  params: z.object({ orderId: idSchema }),
  body: physicalMenuPaySchema,
  rateLimit: RATE_LIMITS.payments,
  handler: async ({ auth, params, body, now }) => payOrder(auth, params.orderId, body, now),
});
