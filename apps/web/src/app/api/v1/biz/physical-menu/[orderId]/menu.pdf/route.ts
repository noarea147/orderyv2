import { idSchema, queryBoolean } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { safeName } from '@/server/physical-menu/admin';
import { orderFile, requireOrder } from '@/server/physical-menu/orders';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Print-ready menu PDF (3 mm bleed, crop marks, empty tile frames) — ?inline=1 to display',
  tags: ['biz:physical-menu'],
  auth: 'user',
  params: z.object({ orderId: idSchema }),
  query: z.object({ inline: queryBoolean }),
  handler: async ({ auth, params, query }) => {
    const order = await requireOrder(auth, params.orderId, 'physical_menu:read');
    const pdf = await orderFile(order, 'menu');
    const name = `${safeName(order.venue.name)}-${order.id.slice(-6).toLowerCase()}-menu.pdf`;
    return new Response(new Uint8Array(pdf), {
      headers: {
        'content-type': 'application/pdf',
        'content-disposition': `${query.inline ? 'inline' : 'attachment'}; filename="${name}"`,
        'cache-control': 'private, no-store',
      },
    });
  },
});
