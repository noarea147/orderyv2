import { prisma } from '@ordery/db';
import { idSchema, sectionCreateSchema } from '@ordery/shared';
import { z } from 'zod';
import { audit, route } from '@/server/api';
import { requireAccessTo, touchVenueMenu } from '@/server/biz/common';
import { cleanName } from '@/server/biz/sections';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Add a section at the end of a menu (name in fr/ar/en)',
  tags: ['biz:menu'],
  auth: 'user',
  params: z.object({ menuId: idSchema }),
  body: sectionCreateSchema,
  status: 201,
  handler: async ({ auth, params, body, now }) => {
    const venue = await requireAccessTo(auth, 'menu', params.menuId, 'menu:write');
    const order = await prisma.menuSection.count({ where: { menuId: params.menuId } });
    const section = await prisma.menuSection.create({
      data: { menuId: params.menuId, name: cleanName(body.name), order },
    });
    await touchVenueMenu(venue.id, now);
    await audit(auth, 'section.create', 'menu_section', section.id, body);
    return {
      id: section.id,
      menuId: section.menuId,
      name: section.name,
      order: section.order,
      items: [],
    };
  },
});
