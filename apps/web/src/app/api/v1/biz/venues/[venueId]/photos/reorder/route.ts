import { prisma } from '@ordery/db';
import { idSchema, reorderSchema } from '@ordery/shared';
import { z } from 'zod';
import { ApiError, audit, requireVenueAccess, route } from '@/server/api';
import { applyOrder } from '@/server/biz/common';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Reorder the photo gallery (send every photo id in the new order)',
  tags: ['biz:photos'],
  auth: 'user',
  params: z.object({ venueId: idSchema }),
  body: reorderSchema,
  handler: async ({ auth, params, body }) => {
    const venue = await requireVenueAccess(auth, params.venueId, 'photo:write');
    const owned = await prisma.photo.findMany({
      where: { venueId: venue.id },
      select: { id: true },
    });
    const ownedIds = new Set(owned.map((p) => p.id));
    if (body.ids.some((id) => !ownedIds.has(id)) || new Set(body.ids).size !== body.ids.length) {
      throw new ApiError('BAD_REQUEST', 'Unknown or duplicate photo ids', {
        details: { field: 'ids' },
      });
    }
    await applyOrder(body.ids, (id, order) =>
      prisma.photo.update({ where: { id }, data: { order } }),
    );
    await audit(auth, 'photo.reorder', 'venue', venue.id, { ids: body.ids });
    return { ok: true };
  },
});
