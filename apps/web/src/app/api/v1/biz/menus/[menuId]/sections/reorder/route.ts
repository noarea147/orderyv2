import { prisma } from '@ordery/db';
import { idSchema, reorderSchema } from '@ordery/shared';
import { z } from 'zod';
import { ApiError, audit, route } from '@/server/api';
import { applyOrder, requireAccessTo, touchVenueMenu } from '@/server/biz/common';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Reorder the sections of a menu (drag and drop)',
  tags: ['biz:menu'],
  auth: 'user',
  params: z.object({ menuId: idSchema }),
  body: reorderSchema,
  handler: async ({ auth, params, body, now }) => {
    const venue = await requireAccessTo(auth, 'menu', params.menuId, 'menu:write');
    const sections = await prisma.menuSection.findMany({
      where: { menuId: params.menuId },
      select: { id: true },
    });
    const known = new Set(sections.map((s) => s.id));
    if (body.ids.some((id) => !known.has(id)) || new Set(body.ids).size !== body.ids.length) {
      throw new ApiError('BAD_REQUEST', 'Unknown or duplicate section ids', {
        details: { field: 'ids' },
      });
    }
    await applyOrder(body.ids, (id, order) =>
      prisma.menuSection.update({ where: { id }, data: { order } }),
    );
    await touchVenueMenu(venue.id, now);
    await audit(auth, 'section.reorder', 'menu', params.menuId, { ids: body.ids });
    return { ok: true };
  },
});
