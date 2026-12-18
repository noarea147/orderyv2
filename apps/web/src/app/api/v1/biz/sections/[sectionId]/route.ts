import { prisma } from '@ordery/db';
import { idSchema, sectionUpdateSchema } from '@ordery/shared';
import { z } from 'zod';
import { audit, route } from '@/server/api';
import { requireAccessTo, touchVenueMenu } from '@/server/biz/common';
import { cleanName } from '@/server/biz/sections';
import { markPhysicalMenusOutOfSync } from '@/server/physical-menu-sync';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ sectionId: idSchema });

export const PATCH = route({
  summary: 'Rename a section (translations)',
  tags: ['biz:menu'],
  auth: 'user',
  params,
  body: sectionUpdateSchema,
  handler: async ({ auth, params, body, now }) => {
    const venue = await requireAccessTo(auth, 'section', params.sectionId, 'menu:write');
    const section = await prisma.menuSection.update({
      where: { id: params.sectionId },
      data: body.name ? { name: cleanName(body.name) } : {},
    });
    await touchVenueMenu(venue.id, now);
    await audit(auth, 'section.update', 'menu_section', section.id, body);
    return { id: section.id, menuId: section.menuId, name: section.name, order: section.order };
  },
});

export const DELETE = route({
  summary: 'Delete a section and its items',
  tags: ['biz:menu'],
  auth: 'user',
  params,
  handler: async ({ auth, params, now }) => {
    const venue = await requireAccessTo(auth, 'section', params.sectionId, 'menu:write');
    await prisma.$transaction(async (tx) => {
      const section = await tx.menuSection.delete({ where: { id: params.sectionId } });
      await tx.menuSection.updateMany({
        where: { menuId: section.menuId, order: { gt: section.order } },
        data: { order: { decrement: 1 } },
      });
      await touchVenueMenu(venue.id, now, tx);
      await markPhysicalMenusOutOfSync({ venueId: venue.id }, { db: tx });
    });
    await audit(auth, 'section.delete', 'menu_section', params.sectionId);
    return undefined;
  },
});
