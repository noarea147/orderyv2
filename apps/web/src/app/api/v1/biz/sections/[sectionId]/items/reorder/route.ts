import { idSchema, menuReorderSchema } from '@ordery/shared';
import { z } from 'zod';
import { audit, route } from '@/server/api';
import { requireAccessTo } from '@/server/biz/common';
import { reorderItems } from '@/server/biz/menu';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary:
    'Set the item order of a section; ids from other sections of the venue are moved here (drag across sections)',
  tags: ['biz:menu'],
  auth: 'user',
  params: z.object({ sectionId: idSchema }),
  body: menuReorderSchema,
  handler: async ({ auth, params, body, now }) => {
    const venue = await requireAccessTo(auth, 'section', params.sectionId, 'menu:write');
    await reorderItems(venue.id, params.sectionId, body.ids, now);
    await audit(auth, 'item.reorder', 'menu_section', params.sectionId, { ids: body.ids });
    return { ok: true };
  },
});
