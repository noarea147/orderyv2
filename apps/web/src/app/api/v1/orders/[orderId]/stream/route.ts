import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { accessTokenOf, loadOrderForViewer } from '@/server/orders/access';
import { loadOrder, paymentOf, toOrderDto } from '@/server/orders/dto';
import { channels, sseResponse } from '@/server/sse';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Live status of an order (SSE `order.updated` events; the current state is sent first)',
  tags: ['orders'],
  auth: 'public',
  params: z.object({ orderId: idSchema }),
  query: z.object({ token: z.string().max(100).optional() }),
  handler: async ({ auth, params, request, url, now }) => {
    const { order, viewer } = await loadOrderForViewer(auth, params.orderId, accessTokenOf(request, url));
    return sseResponse(request, {
      channels: [channels.order(order.id)],
      initial: async () => {
        const fresh = (await loadOrder(order.id)) ?? order;
        const payment = await paymentOf(order.id);
        return [
          {
            event: 'order.updated',
            data: {
              type: 'order.updated',
              order: toOrderDto(fresh, {
                staff: viewer === 'staff',
                paymentId: payment?.id ?? null,
                // Same as `GET /orders/:id`: the customer keeps the link to the payment page.
                paymentUrl: payment?.status === 'pending' && viewer !== 'staff' ? payment.paymentUrl : null,
              }),
              at: now.toISOString(),
            },
          },
        ];
      },
    });
  },
});
