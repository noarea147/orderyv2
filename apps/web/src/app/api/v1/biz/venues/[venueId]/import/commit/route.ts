import { idSchema, menuImportCommitSchema } from '@ordery/shared';
import { z } from 'zod';
import { audit, requireVenueAccess, route } from '@/server/api';
import { commitImport } from '@/server/biz/import';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary:
    'Save a reviewed import (CSV or photo AI). append merges by French names and logs price changes; replace empties the menu first',
  tags: ['biz:import'],
  auth: 'user',
  params: z.object({ venueId: idSchema }),
  body: menuImportCommitSchema,
  status: 201,
  handler: async ({ auth, params, body, user, now }) => {
    const venue = await requireVenueAccess(auth, params.venueId, 'menu:import');
    const result = await commitImport(venue.id, venue.businessId, body, user.id, now);
    await audit(auth, 'menu.import', 'venue', venue.id, { mode: body.mode, ...result });
    return result;
  },
});
