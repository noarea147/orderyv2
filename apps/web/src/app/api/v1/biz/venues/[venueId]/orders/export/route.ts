import { idSchema, orderHistoryQuerySchema } from '@ordery/shared';
import { z } from 'zod';
import { assertPlanFeature, audit, requireVenueAccess, route } from '@/server/api';
import { exportHistoryCsv } from '@/server/orders/board';
import { requestLocale } from '@/server/public/context';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Order history as CSV (same filters as the history; plan feature `csvExport`)',
  tags: ['biz', 'orders'],
  auth: 'user',
  params: z.object({ venueId: idSchema }),
  query: orderHistoryQuerySchema.omit({ cursor: true, limit: true }),
  handler: async ({ auth, params, query, request, now, user }) => {
    const venue = await requireVenueAccess(auth, params.venueId, 'order:export');
    await assertPlanFeature(venue.businessId, 'csvExport');
    const csv = await exportHistoryCsv(venue.id, query, requestLocale(request, auth));
    await audit(user, 'order.export', 'venue', venue.id, query);
    const day = now.toISOString().slice(0, 10);
    return new Response(csv, {
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="orders-${venue.slug}-${day}.csv"`,
        'cache-control': 'no-store',
      },
    });
  },
});
