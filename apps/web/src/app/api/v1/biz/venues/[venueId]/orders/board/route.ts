import { idSchema, localDayBounds, toLocalDate } from '@ordery/shared';
import { z } from 'zod';
import { requireVenueAccess, route } from '@/server/api';
import { loadBoard } from '@/server/orders/board';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Live order board: active + recently served orders, open service requests, ordering toggles',
  tags: ['biz', 'orders'],
  auth: 'user',
  params: z.object({ venueId: idSchema }),
  handler: async ({ auth, params, now }) => {
    const venue = await requireVenueAccess(auth, params.venueId, 'order:board');
    return loadBoard(venue.id, now, localDayBounds(toLocalDate(now)));
  },
});
