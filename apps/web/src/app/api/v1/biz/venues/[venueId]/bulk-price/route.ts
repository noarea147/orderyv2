import { bulkPriceSchema, idSchema } from '@ordery/shared';
import { z } from 'zod';
import { audit, requireVenueAccess, route } from '@/server/api';
import { bulkPriceUpdate } from '@/server/biz/menu';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary:
    'Bulk price update: +X% or +X DT on selected items (and variants), rounded to 100/500 millimes. preview=true returns the rows without saving',
  tags: ['biz:menu'],
  auth: 'user',
  params: z.object({ venueId: idSchema }),
  body: bulkPriceSchema,
  handler: async ({ auth, params, body, user, now }) => {
    const venue = await requireVenueAccess(auth, params.venueId, 'menu:bulk_price');
    const result = await bulkPriceUpdate(venue.id, body, user.id, now);
    if (!result.preview) {
      await audit(auth, 'item.bulk_price', 'venue', venue.id, {
        mode: body.mode,
        value: body.value,
        roundTo: body.roundTo ?? null,
        changed: result.changed,
      });
    }
    return result;
  },
});
