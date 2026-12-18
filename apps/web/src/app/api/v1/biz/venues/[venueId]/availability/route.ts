import { prisma } from '@ordery/db';
import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { ApiError, audit, requireVenueAccess, route } from '@/server/api';
import { setAvailability } from '@/server/biz/menu';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Set availability of several items at once (sold out today / back in stock)',
  tags: ['biz:menu'],
  auth: 'user',
  params: z.object({ venueId: idSchema }),
  body: z.object({ itemIds: z.array(idSchema).min(1).max(500), available: z.boolean() }),
  handler: async ({ auth, params, body, now }) => {
    const venue = await requireVenueAccess(auth, params.venueId, 'menu:availability');
    const owned = await prisma.menuItem.count({
      where: { id: { in: body.itemIds }, section: { menu: { venueId: venue.id } } },
    });
    if (owned !== new Set(body.itemIds).size) {
      throw new ApiError('BAD_REQUEST', 'Some items do not belong to this venue', {
        details: { field: 'itemIds' },
      });
    }
    const updated = await setAvailability(body.itemIds, body.available, now);
    await audit(auth, 'item.availability_bulk', 'venue', venue.id, body);
    return { updated };
  },
});
