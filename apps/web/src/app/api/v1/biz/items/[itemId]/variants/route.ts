import { idSchema, variantInputSchema } from '@ordery/shared';
import { z } from 'zod';
import { audit, route } from '@/server/api';
import { requireAccessTo } from '@/server/biz/common';
import { createVariant } from '@/server/biz/menu';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Add a variant (e.g. Petit / Grand) to an item',
  tags: ['biz:menu'],
  auth: 'user',
  params: z.object({ itemId: idSchema }),
  body: variantInputSchema.omit({ id: true }),
  status: 201,
  handler: async ({ auth, params, body, user, now }) => {
    const venue = await requireAccessTo(auth, 'item', params.itemId, 'menu:write');
    const variant = await createVariant(venue.id, params.itemId, body, user.id, now);
    await audit(auth, 'variant.create', 'item_variant', variant.id, body);
    return variant;
  },
});
