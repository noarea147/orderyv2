import { orderCreateSchema } from '@tawla/shared';
import { z } from 'zod';
import { RATE_LIMITS, route } from '@/server/api';
import { requestOrigin } from '@/server/http';
import { createOrder } from '@/server/orders/create';
import { orderViewSchema } from '@/server/orders/dto';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const body = orderCreateSchema.and(
  z.object({
    /**
     * Where Konnect sends the payer back (site path or `tawla://` link); `{orderId}` and `{accessToken}`
     * are filled in. Default: the QR order page.
     */
    returnUrl: z.string().trim().max(500).nullish(),
  }),
);

export const POST = route({
  summary: 'Place an order (guest with name + phone, or signed-in customer)',
  description:
    'Prices are recomputed server-side from the menu. Send an `Idempotency-Key` header (or `idempotencyKey`) so retries never create a second order. Konnect orders return `paymentUrl` (redirect the customer); cash orders are paid at the counter. The response carries `accessToken`: keep it to read / stream the order as a guest.',
  tags: ['orders'],
  auth: 'public',
  body,
  rateLimit: RATE_LIMITS.orders,
  status: 201,
  response: orderViewSchema,
  handler: async ({ body, auth, now, request }) => {
    const { returnUrl, ...input } = body;
    const result = await createOrder(input, {
      auth,
      now,
      origin: requestOrigin(request),
      idempotencyKey: request.headers.get('idempotency-key'),
      returnUrl: returnUrl ?? null,
    });
    return result.order;
  },
});
