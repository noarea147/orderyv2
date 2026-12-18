import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { requireVenueAccess, route } from '@/server/api';
import { physicalSyncState } from '@/server/dashboard/overview';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'How many active physical menus no longer match the digital prices (menu editor notice)',
  tags: ['biz:dashboard'],
  auth: 'user',
  params: z.object({ venueId: idSchema }),
  handler: async ({ auth, params }) => {
    await requireVenueAccess(auth, params.venueId, 'physical_menu:swap_guide');
    return physicalSyncState(params.venueId);
  },
});
