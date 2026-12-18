import { prisma } from '@ordery/db';
import { idSchema, reorderSchema } from '@ordery/shared';
import { z } from 'zod';
import { ApiError, audit, requireVenueAccess, route } from '@/server/api';
import { applyOrder } from '@/server/biz/common';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Reorder the menus of a venue',
  tags: ['biz:menu'],
  auth: 'user',
  params: z.object({ venueId: idSchema }),
  body: reorderSchema,
  handler: async ({ auth, params, body }) => {
    const venue = await requireVenueAccess(auth, params.venueId, 'menu:write');
    const menus = await prisma.menu.findMany({
      where: { venueId: venue.id },
      select: { id: true },
    });
    const known = new Set(menus.map((m) => m.id));
    if (body.ids.some((id) => !known.has(id)) || new Set(body.ids).size !== body.ids.length) {
      throw new ApiError('BAD_REQUEST', 'Unknown or duplicate menu ids', {
        details: { field: 'ids' },
      });
    }
    await applyOrder(body.ids, (id, order) =>
      prisma.menu.update({ where: { id }, data: { order } }),
    );
    await audit(auth, 'menu.reorder', 'venue', venue.id, { ids: body.ids });
    return { ok: true };
  },
});
