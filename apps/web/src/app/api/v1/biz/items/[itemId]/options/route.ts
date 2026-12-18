import { idSchema, optionInputSchema } from '@ordery/shared';
import { z } from 'zod';
import { audit, route } from '@/server/api';
import { requireAccessTo } from '@/server/biz/common';
import { createOption } from '@/server/biz/menu';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary:
    "Add an option (group + name + extra price, e.g. Lait → Lait d'avoine +1,000) to an item",
  tags: ['biz:menu'],
  auth: 'user',
  params: z.object({ itemId: idSchema }),
  body: optionInputSchema.omit({ id: true }),
  status: 201,
  handler: async ({ auth, params, body, now }) => {
    const venue = await requireAccessTo(auth, 'item', params.itemId, 'menu:write');
    const option = await createOption(venue.id, params.itemId, body, now);
    await audit(auth, 'option.create', 'item_option', option.id, body);
    return option;
  },
});
