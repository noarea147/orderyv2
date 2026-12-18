import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { requireVenueAccess, route } from '@/server/api';
import { venueChecklist } from '@/server/biz/venues';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Publish checklist: what the venue still misses (required + recommended)',
  tags: ['biz:venue'],
  auth: 'user',
  params: z.object({ venueId: idSchema }),
  handler: async ({ auth, params }) => {
    await requireVenueAccess(auth, params.venueId, 'venue:read_private');
    return venueChecklist(params.venueId);
  },
});
