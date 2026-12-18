import { prisma } from '@ordery/db';
import { idSchema, itemUpdateSchema } from '@ordery/shared';
import { z } from 'zod';
import { audit, diffOf, route } from '@/server/api';
import { requireAccessTo } from '@/server/biz/common';
import { deleteItem, loadItem, updateItem } from '@/server/biz/menu';
import { assertOwnImages } from '@/server/uploads';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ itemId: idSchema });

export const GET = route({
  summary: 'One menu item (editor view)',
  tags: ['biz:menu'],
  auth: 'user',
  params,
  handler: async ({ auth, params }) => {
    await requireAccessTo(auth, 'item', params.itemId, 'venue:read_private');
    return loadItem(params.itemId, prisma);
  },
});

export const PATCH = route({
  summary:
    'Update an item: translations, price (logged), photo, tags, allergens, availability, section (move), variants/options (replace)',
  tags: ['biz:menu'],
  auth: 'user',
  params,
  body: itemUpdateSchema,
  handler: async ({ auth, params, body, user, now }) => {
    const venue = await requireAccessTo(auth, 'item', params.itemId, 'menu:write');
    if (body.photo) {
      const current = await prisma.menuItem.findUnique({ where: { id: params.itemId }, select: { photo: true } });
      await assertOwnImages([body.photo], {
        userId: user.id,
        venueId: venue.id,
        previous: [current?.photo],
        field: 'photo',
      });
    }
    const { item, before } = await updateItem(venue.id, params.itemId, body, user.id, now);
    await audit(
      auth,
      'item.update',
      'menu_item',
      item.id,
      diffOf(before as Record<string, unknown>, item as Record<string, unknown>),
    );
    return item;
  },
});

export const DELETE = route({
  summary: 'Delete an item',
  tags: ['biz:menu'],
  auth: 'user',
  params,
  handler: async ({ auth, params, now }) => {
    const venue = await requireAccessTo(auth, 'item', params.itemId, 'menu:write');
    await deleteItem(venue.id, params.itemId, now);
    await audit(auth, 'item.delete', 'menu_item', params.itemId);
    return undefined;
  },
});
