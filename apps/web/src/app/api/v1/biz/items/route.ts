import { itemCreateSchema } from '@tawla/shared';
import { audit, route } from '@/server/api';
import { requireAccessTo } from '@/server/biz/common';
import { createItem } from '@/server/biz/menu';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Create a menu item (with variants and options) at the end of its section',
  tags: ['biz:menu'],
  auth: 'user',
  body: itemCreateSchema,
  status: 201,
  handler: async ({ auth, body, now }) => {
    const venue = await requireAccessTo(auth, 'section', body.sectionId, 'menu:write');
    const item = await createItem(venue.id, venue.businessId, body, now);
    await audit(auth, 'item.create', 'menu_item', item.id, {
      name: body.name,
      priceMillimes: body.priceMillimes,
    });
    return item;
  },
});
