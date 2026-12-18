import { prisma } from '@ordery/db';
import { idSchema, menuUpdateSchema } from '@ordery/shared';
import { z } from 'zod';
import { ApiError, audit, route } from '@/server/api';
import { requireAccessTo, touchVenueMenu } from '@/server/biz/common';
import { markPhysicalMenusOutOfSync } from '@/server/physical-menu-sync';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ menuId: idSchema });

export const PATCH = route({
  summary: 'Rename a menu, change its time window or make it the default',
  tags: ['biz:menu'],
  auth: 'user',
  params,
  body: menuUpdateSchema,
  handler: async ({ auth, params, body, now }) => {
    const venue = await requireAccessTo(auth, 'menu', params.menuId, 'menu:write');
    const menu = await prisma.$transaction(async (tx) => {
      if (body.isDefault === true)
        await tx.menu.updateMany({ where: { venueId: venue.id }, data: { isDefault: false } });
      if (body.isDefault === false) {
        const others = await tx.menu.count({
          where: { venueId: venue.id, isDefault: true, id: { not: params.menuId } },
        });
        if (others === 0)
          throw new ApiError(
            'CONFLICT',
            'A venue needs a default menu: make another menu the default instead',
          );
      }
      const updated = await tx.menu.update({
        where: { id: params.menuId },
        data: {
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.isDefault !== undefined ? { isDefault: body.isDefault } : {}),
          ...('activeFrom' in body
            ? { activeFrom: body.activeFrom ?? null, activeTo: body.activeTo ?? null }
            : {}),
        },
      });
      await touchVenueMenu(venue.id, now, tx);
      return updated;
    });
    await audit(auth, 'menu.update', 'menu', menu.id, body);
    return menu;
  },
});

export const DELETE = route({
  summary: 'Delete a menu with its sections and items',
  tags: ['biz:menu'],
  auth: 'user',
  params,
  handler: async ({ auth, params, now }) => {
    const venue = await requireAccessTo(auth, 'menu', params.menuId, 'menu:write');
    await prisma.$transaction(async (tx) => {
      const menu = await tx.menu.delete({ where: { id: params.menuId } });
      if (menu.isDefault) {
        const next = await tx.menu.findFirst({
          where: { venueId: venue.id },
          orderBy: { order: 'asc' },
        });
        if (next) await tx.menu.update({ where: { id: next.id }, data: { isDefault: true } });
      }
      await touchVenueMenu(venue.id, now, tx);
      await markPhysicalMenusOutOfSync({ venueId: venue.id }, { db: tx });
    });
    await audit(auth, 'menu.delete', 'menu', params.menuId);
    return undefined;
  },
});
