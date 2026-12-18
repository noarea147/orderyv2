import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { requireAccessTo } from '@/server/biz/common';
import { itemPriceHistory } from '@/server/dashboard/overview';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Price change history of an item and its variants (newest first, max 50)',
  tags: ['biz:menu'],
  auth: 'user',
  params: z.object({ itemId: idSchema }),
  handler: async ({ auth, params }) => {
    await requireAccessTo(auth, 'item', params.itemId, 'menu:write');
    return { items: await itemPriceHistory(params.itemId) };
  },
});
