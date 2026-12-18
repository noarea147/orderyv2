import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { requireVenueAccess, route } from '@/server/api';
import { channels, sseResponse } from '@/server/sse';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary:
    'Board stream (SSE): `order.created`, `order.updated` ({ type, order, at }), `service.created`, `service.updated` ({ request, at })',
  tags: ['biz', 'orders'],
  auth: 'user',
  params: z.object({ venueId: idSchema }),
  handler: async ({ auth, params, request, now }) => {
    const venue = await requireVenueAccess(auth, params.venueId, 'order:board');
    return sseResponse(request, {
      channels: [channels.venueOrders(venue.id)],
      initial: [{ event: 'ready', data: { at: now.toISOString() } }],
    });
  },
});
