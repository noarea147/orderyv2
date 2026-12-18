import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { requireVenueAccess, route } from '@/server/api';
import { dashboardOverview } from '@/server/dashboard/overview';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: "Dashboard home: today's snapshot, open status, checklist and next best actions",
  tags: ['biz:dashboard'],
  auth: 'user',
  params: z.object({ venueId: idSchema }),
  handler: async ({ auth, params, now }) => {
    await requireVenueAccess(auth, params.venueId, 'venue:read_private');
    return dashboardOverview(params.venueId, auth.actor, now);
  },
});
