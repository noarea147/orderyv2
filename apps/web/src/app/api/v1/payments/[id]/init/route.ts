import { prisma } from '@ordery/db';
import { idSchema, paymentDtoSchema, paymentInitSchema } from '@ordery/shared';
import { z } from 'zod';
import { ApiError, RATE_LIMITS, route } from '@/server/api';
import { requestOrigin } from '@/server/http';
import { assertPaymentAccess, initPayment, toPaymentDto } from '@/server/payments';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Starts the payment with its provider. Konnect → `paymentUrl` (redirect the payer there; they
 * come back to `returnUrl?payment=success|failed&paymentId=…`). Cash → no URL, stays pending.
 * Guests paying an order pass the order `accessToken` as `?token=` (or `x-access-token`).
 */
export const POST = route({
  summary: 'Initialise a payment and get the hosted payment URL',
  tags: ['payments'],
  auth: 'public',
  rateLimit: RATE_LIMITS.payments,
  params: z.object({ id: idSchema }),
  query: z.object({ token: z.string().max(200).optional() }),
  body: paymentInitSchema,
  response: paymentDtoSchema,
  handler: async ({ params, query, body, auth, request }) => {
    const payment = await prisma.payment.findUnique({ where: { id: params.id } });
    if (!payment) throw new ApiError('NOT_FOUND', 'Payment not found');
    await assertPaymentAccess(auth, payment, query.token ?? request.headers.get('x-access-token'));
    const updated = await initPayment(payment.id, {
      origin: requestOrigin(request),
      returnUrl: body.returnUrl,
      payer: auth.user
        ? { name: auth.user.name, email: auth.user.email, phone: auth.user.phone }
        : undefined,
    });
    return toPaymentDto(updated);
  },
});
