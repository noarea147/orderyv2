import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { audit, requireVenueAccess, route } from '@/server/api';
import { resetVenueAvailability } from '@/server/biz/menu';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary:
    'Mark every item available again now (the nightly job does it automatically when resetAvailabilityAtMidnight is on)',
  tags: ['biz:menu'],
  auth: 'user',
  params: z.object({ venueId: idSchema }),
  handler: async ({ auth, params }) => {
    const venue = await requireVenueAccess(auth, params.venueId, 'menu:availability');
    const updated = await resetVenueAvailability(venue.id);
    await audit(auth, 'item.availability_reset', 'venue', venue.id, { updated });
    return { updated };
  },
});
