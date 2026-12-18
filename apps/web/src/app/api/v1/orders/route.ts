import { orderCreateSchema } from '@ordery/shared';
import { z } from 'zod';
import { RATE_LIMITS, route } from '@/server/api';
import { enforceRateLimit } from '@/server/rate-limit';
import { requestOrigin } from '@/server/http';
import { createOrder } from '@/server/orders/create';
import { orderViewSchema } from '@/server/orders/dto';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const body = orderCreateSchema.and(
  z.object({
    /**
     * Where Konnect sends the payer back (site path or `ordery://` link); `{orderId}` and `{accessToken}`
     * are filled in. Default: the QR order page.
     */
    returnUrl: z.string().trim().max(500).nullish(),
  }),
);

export const POST = route({
  summary: 'Place a table order by QR or a pickup order (guest pickup requires name and phone)',
  description:
    'Prices are recomputed server-side from the menu. Send an `Idempotency-Key` header (or `idempotencyKey`) so retries never create a second order. Konnect orders return `paymentUrl` (redirect the customer); cash orders are paid at the counter. The response carries `accessToken`: keep it to read / stream the order as a guest.',
  tags: ['orders'],
  auth: 'public',
  body,
  rateLimit: RATE_LIMITS.orders,
  status: 201,
  response: orderViewSchema,
  handler: async ({ body, auth, now, request, ip }) => {
    const { returnUrl, ...input } = body;
    // Guests of one café share its IP: each table (or the venue, for pickup) has its own budget.
    const scope = auth.user
      ? `u:${auth.user.id}`
      : `ip:${ip}:${input.type === 'dine_in' && input.qrToken ? input.qrToken : input.venueId}`;
    await enforceRateLimit(RATE_LIMITS.ordersPlace, scope);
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
