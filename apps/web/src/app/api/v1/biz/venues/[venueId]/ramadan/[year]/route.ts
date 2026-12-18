import { prisma } from '@ordery/db';
import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { audit, requireVenueAccess, route } from '@/server/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const DELETE = route({
  summary: 'Remove the Ramadan hours of a year (normal hours apply)',
  tags: ['biz:hours'],
  auth: 'user',
  params: z.object({ venueId: idSchema, year: z.coerce.number().int().min(2000).max(2100) }),
  handler: async ({ auth, params }) => {
    const venue = await requireVenueAccess(auth, params.venueId, 'hours:write');
    await prisma.ramadanSchedule.deleteMany({ where: { venueId: venue.id, year: params.year } });
    await audit(auth, 'ramadan.delete', 'venue', venue.id, { year: params.year });
    return undefined;
  },
});
