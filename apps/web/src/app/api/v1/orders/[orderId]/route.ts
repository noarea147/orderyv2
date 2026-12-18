import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { accessTokenOf, loadOrderForViewer } from '@/server/orders/access';
import { orderViewSchema, paymentOf, toOrderDto } from '@/server/orders/dto';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Read an order (its customer, the guest holding `?token=` / `x-access-token`, or venue staff)',
  tags: ['orders'],
  auth: 'public',
  params: z.object({ orderId: idSchema }),
  query: z.object({ token: z.string().max(100).optional() }),
  response: orderViewSchema,
  handler: async ({ auth, params, request, url }) => {
    const { order, viewer } = await loadOrderForViewer(auth, params.orderId, accessTokenOf(request, url));
    const payment = await paymentOf(order.id);
    return toOrderDto(order, {
      staff: viewer === 'staff',
      paymentId: payment?.id ?? null,
      paymentUrl: payment?.status === 'pending' && viewer !== 'staff' ? payment.paymentUrl : null,
    });
  },
});
