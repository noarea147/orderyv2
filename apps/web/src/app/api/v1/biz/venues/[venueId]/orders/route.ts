import { idSchema, orderHistoryQuerySchema } from '@tawla/shared';
import { z } from 'zod';
import { requireVenueAccess, route } from '@/server/api';
import { loadHistory } from '@/server/orders/board';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Order history of a venue (filters: status csv, type, from/to local dates, tableId)',
  tags: ['biz', 'orders'],
  auth: 'user',
  params: z.object({ venueId: idSchema }),
  query: orderHistoryQuerySchema,
  handler: async ({ auth, params, query }) => {
    const venue = await requireVenueAccess(auth, params.venueId, 'order:history');
    return loadHistory(venue.id, query);
  },
});
