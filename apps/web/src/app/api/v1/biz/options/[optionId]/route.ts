import { prisma } from '@ordery/db';
import { idSchema, optionInputSchema } from '@ordery/shared';
import { z } from 'zod';
import { audit, route } from '@/server/api';
import { requireAccessTo, touchVenueMenu } from '@/server/biz/common';
import { updateOption } from '@/server/biz/menu';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ optionId: idSchema });

export const PATCH = route({
  summary: 'Edit an option',
  tags: ['biz:menu'],
  auth: 'user',
  params,
  body: optionInputSchema.omit({ id: true }).partial(),
  handler: async ({ auth, params, body, now }) => {
    const venue = await requireAccessTo(auth, 'option', params.optionId, 'menu:write');
    const option = await updateOption(venue.id, params.optionId, body, now);
    await audit(auth, 'option.update', 'item_option', option.id, body);
    return option;
  },
});

export const DELETE = route({
  summary: 'Delete an option',
  tags: ['biz:menu'],
  auth: 'user',
  params,
  handler: async ({ auth, params, now }) => {
    const venue = await requireAccessTo(auth, 'option', params.optionId, 'menu:write');
    await prisma.itemOption.delete({ where: { id: params.optionId } });
    await touchVenueMenu(venue.id, now);
    await audit(auth, 'option.delete', 'item_option', params.optionId);
    return undefined;
  },
});
