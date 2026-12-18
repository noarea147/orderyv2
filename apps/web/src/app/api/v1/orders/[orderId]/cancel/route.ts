import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { ApiError, RATE_LIMITS, route } from '@/server/api';
import { accessTokenOf, loadOrderForViewer } from '@/server/orders/access';
import { orderViewSchema } from '@/server/orders/dto';
import { cancelOwnOrder } from '@/server/orders/status';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Cancel my order (customer or guest token) while the venue has not accepted it',
  tags: ['orders'],
  auth: 'public',
  params: z.object({ orderId: idSchema }),
  query: z.object({ token: z.string().max(100).optional() }),
  rateLimit: RATE_LIMITS.ordersCancel,
  response: orderViewSchema,
  handler: async ({ auth, params, request, url, now }) => {
    const { order, viewer } = await loadOrderForViewer(auth, params.orderId, accessTokenOf(request, url));
    if (viewer === 'staff' && order.userId !== auth.user?.id) {
      throw new ApiError('FORBIDDEN', 'Staff change orders from the order board');
    }
    return cancelOwnOrder(order, now);
  },
});
