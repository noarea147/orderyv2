import { prisma } from '@ordery/db';
import { idSchema, paymentDtoSchema } from '@ordery/shared';
import { z } from 'zod';
import { ApiError, route } from '@/server/api';
import { assertPaymentAccess, reconcilePayment, toPaymentDto } from '@/server/payments';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Payment status for the return page. A pending payment is first re-checked with the provider,
 * so the answer is right even when the webhook is late.
 */
export const GET = route({
  summary: 'Payment status (re-checked with the provider while pending)',
  tags: ['payments'],
  auth: 'public',
  params: z.object({ id: idSchema }),
  query: z.object({ token: z.string().max(200).optional() }),
  response: paymentDtoSchema,
  handler: async ({ params, query, auth, request }) => {
    const payment = await prisma.payment.findUnique({ where: { id: params.id } });
    if (!payment) throw new ApiError('NOT_FOUND', 'Payment not found');
    await assertPaymentAccess(auth, payment, query.token ?? request.headers.get('x-access-token'));
    return toPaymentDto(await reconcilePayment(payment.id));
  },
});
