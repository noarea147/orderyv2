import { TILE_CHARS, idSchema } from '@ordery/shared';
import { z } from 'zod';
import { ApiError, route } from '@/server/api';
import { readKit, requireOrder } from '@/server/physical-menu/orders';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Digit kit summary: tiles needed per digit (0–9 + blank) for all prices, spares, total',
  tags: ['biz:physical-menu'],
  auth: 'user',
  params: z.object({ orderId: idSchema }),
  handler: async ({ auth, params }) => {
    const order = await requireOrder(auth, params.orderId, 'physical_menu:read');
    const kit = readKit(order.digitKit);
    if (!kit) throw new ApiError('NOT_FOUND', 'No digit kit yet');
    return {
      ...kit,
      copies: order.quantity,
      lines: TILE_CHARS.map((tile) => ({
        tile,
        needed: kit.needed[tile],
        spares: kit.spares[tile],
        total: kit.total[tile],
      })).filter((l) => l.total > 0),
    };
  },
});
