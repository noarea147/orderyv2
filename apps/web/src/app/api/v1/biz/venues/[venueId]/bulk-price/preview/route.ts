import { bulkPriceSchema, idSchema } from '@ordery/shared';
import { z } from 'zod';
import { requireVenueAccess, route } from '@/server/api';
import { bulkPriceUpdate } from '@/server/biz/menu';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Preview a bulk price update: old/new price per row, nothing saved',
  tags: ['biz:menu'],
  auth: 'user',
  params: z.object({ venueId: idSchema }),
  body: bulkPriceSchema,
  handler: async ({ auth, params, body, user, now }) => {
    const venue = await requireVenueAccess(auth, params.venueId, 'menu:bulk_price');
    return bulkPriceUpdate(venue.id, { ...body, preview: true }, user.id, now);
  },
});
