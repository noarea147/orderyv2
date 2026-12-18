import { idSchema, reorderResponseSchema } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { accessTokenOf, loadOrderForViewer } from '@/server/orders/access';
import { reorder } from '@/server/orders/reorder';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: '"Order again": the lines of a past order that can be ordered now, re-priced, and what changed since',
  tags: ['orders'],
  auth: 'public',
  params: z.object({ orderId: idSchema }),
  query: z.object({ token: z.string().max(100).optional() }),
  response: reorderResponseSchema,
  handler: async ({ auth, params, request, url, now }) => {
    const { order } = await loadOrderForViewer(auth, params.orderId, accessTokenOf(request, url));
    return reorder(order, now);
  },
});
