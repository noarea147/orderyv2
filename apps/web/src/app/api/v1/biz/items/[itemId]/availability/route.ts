import { idSchema, itemAvailabilitySchema } from '@ordery/shared';
import { z } from 'zod';
import { audit, route } from '@/server/api';
import { requireAccessTo } from '@/server/biz/common';
import { loadItem, setAvailability } from '@/server/biz/menu';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const PATCH = route({
  summary: 'Mark an item sold out today / available again (waiters may do this)',
  tags: ['biz:menu'],
  auth: 'user',
  params: z.object({ itemId: idSchema }),
  body: itemAvailabilitySchema,
  handler: async ({ auth, params, body, now }) => {
    await requireAccessTo(auth, 'item', params.itemId, 'menu:availability');
    await setAvailability([params.itemId], body.available, now);
    await audit(auth, 'item.availability', 'menu_item', params.itemId, body);
    return loadItem(params.itemId);
  },
});
