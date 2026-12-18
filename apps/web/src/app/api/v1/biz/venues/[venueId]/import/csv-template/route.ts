import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { requireVenueAccess, route } from '@/server/api';
import { csvTemplate } from '@/server/biz/import';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Download the menu CSV template (UTF-8, `;` separated, with example rows)',
  tags: ['biz:import'],
  auth: 'user',
  params: z.object({ venueId: idSchema }),
  handler: async ({ auth, params }) => {
    await requireVenueAccess(auth, params.venueId, 'menu:import');
    return new Response(csvTemplate(), {
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': 'attachment; filename="ordery-menu-template.csv"',
        'cache-control': 'private, max-age=3600',
      },
    });
  },
});
