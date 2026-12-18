import { idSchema, priceUpdateSchema } from '@ordery/shared';
import { z } from 'zod';
import { audit, route } from '@/server/api';
import { requireAccessTo } from '@/server/biz/common';
import { setItemPrice } from '@/server/biz/menu';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const PATCH = route({
  summary: 'Inline price edit (logs a PriceChange and flags physical menus out of sync)',
  tags: ['biz:menu'],
  auth: 'user',
  params: z.object({ itemId: idSchema }),
  body: priceUpdateSchema,
  handler: async ({ auth, params, body, user, now }) => {
    const venue = await requireAccessTo(auth, 'item', params.itemId, 'menu:write');
    const { item, before } = await setItemPrice(
      venue.id,
      params.itemId,
      body.priceMillimes,
      user.id,
      now,
    );
    await audit(auth, 'item.price', 'menu_item', item.id, {
      priceMillimes: { from: before.priceMillimes, to: item.priceMillimes },
    });
    return item;
  },
});
