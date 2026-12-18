import { idSchema, variantInputSchema } from '@ordery/shared';
import { z } from 'zod';
import { audit, route } from '@/server/api';
import { requireAccessTo } from '@/server/biz/common';
import { deleteVariant, updateVariant } from '@/server/biz/menu';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ variantId: idSchema });

export const PATCH = route({
  summary: 'Edit a variant (a price change is logged and flags physical menus)',
  tags: ['biz:menu'],
  auth: 'user',
  params,
  body: variantInputSchema.omit({ id: true }).partial(),
  handler: async ({ auth, params, body, user, now }) => {
    const venue = await requireAccessTo(auth, 'variant', params.variantId, 'menu:write');
    const variant = await updateVariant(venue.id, params.variantId, body, user.id, now);
    await audit(auth, 'variant.update', 'item_variant', variant.id, body);
    return variant;
  },
});

export const DELETE = route({
  summary: 'Delete a variant',
  tags: ['biz:menu'],
  auth: 'user',
  params,
  handler: async ({ auth, params, now }) => {
    const venue = await requireAccessTo(auth, 'variant', params.variantId, 'menu:write');
    await deleteVariant(venue.id, params.variantId, now);
    await audit(auth, 'variant.delete', 'item_variant', params.variantId);
    return undefined;
  },
});
