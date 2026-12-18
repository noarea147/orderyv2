import { prisma } from '@ordery/db';
import { idSchema, menuCreateSchema } from '@ordery/shared';
import { z } from 'zod';
import { assertPlanLimit, audit, requireVenueAccess, route } from '@/server/api';
import { touchVenueMenu } from '@/server/biz/common';
import { loadMenuTree } from '@/server/biz/menu';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ venueId: idSchema });

export const GET = route({
  summary: 'Menu editor tree: menus → sections → items (variants, options), plus plan usage',
  tags: ['biz:menu'],
  auth: 'user',
  params,
  handler: async ({ auth, params, now }) => {
    await requireVenueAccess(auth, params.venueId, 'venue:read_private');
    return loadMenuTree(params.venueId, now);
  },
});

export const POST = route({
  summary: 'Create a menu (optional daily time window, e.g. Breakfast 07:00–11:00)',
  tags: ['biz:menu'],
  auth: 'user',
  params,
  body: menuCreateSchema,
  status: 201,
  handler: async ({ auth, params, body, now }) => {
    const venue = await requireVenueAccess(auth, params.venueId, 'menu:write');
    const menu = await prisma.$transaction(async (tx) => {
      await assertPlanLimit(venue.businessId, 'menus', { venueId: venue.id, db: tx });
      const count = await tx.menu.count({ where: { venueId: venue.id } });
      const isDefault = body.isDefault || count === 0;
      if (isDefault)
        await tx.menu.updateMany({ where: { venueId: venue.id }, data: { isDefault: false } });
      const created = await tx.menu.create({
        data: {
          venueId: venue.id,
          name: body.name,
          isDefault,
          activeFrom: body.activeFrom ?? null,
          activeTo: body.activeTo ?? null,
          order: count,
          createdAt: now,
        },
      });
      await touchVenueMenu(venue.id, now, tx);
      return created;
    });
    await audit(auth, 'menu.create', 'menu', menu.id, body);
    return { ...menu, sections: [] };
  },
});
