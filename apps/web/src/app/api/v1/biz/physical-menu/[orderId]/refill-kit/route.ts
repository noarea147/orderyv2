import { idSchema, refillKitSchema, toLocale } from '@ordery/shared';
import { z } from 'zod';
import { RATE_LIMITS, route } from '@/server/api';
import { orderRefillKit } from '@/server/physical-menu/swap';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary:
    'Order a refill kit of digit tiles for a printed menu (default: the suggested refill = missing tiles + spares). Returns the refill order and its payment.',
  tags: ['biz:physical-menu'],
  auth: 'user',
  params: z.object({ orderId: idSchema }),
  body: refillKitSchema,
  rateLimit: RATE_LIMITS.payments,
  status: 201,
  handler: async ({ auth, params, body, user, now }) =>
    orderRefillKit(auth, params.orderId, body, now, toLocale(user.locale)),
});
