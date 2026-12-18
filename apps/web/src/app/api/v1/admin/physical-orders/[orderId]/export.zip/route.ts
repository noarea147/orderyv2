import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { ApiError, authorize, route } from '@/server/api';
import { partnerExport } from '@/server/physical-menu/admin';
import { loadOrderRow } from '@/server/physical-menu/orders';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Partner export: ZIP with the print PDF, the tile sheet PDF and spec.json (sizes, material, quantity, tile counts, address)',
  tags: ['admin:physical-menu'],
  auth: 'admin',
  params: z.object({ orderId: idSchema }),
  handler: async ({ auth, params }) => {
    authorize(auth, 'physical_menu:fulfil');
    const order = await loadOrderRow(params.orderId);
    if (!order) throw new ApiError('NOT_FOUND', 'Physical menu order not found');
    const { zip, filename } = await partnerExport(order);
    return new Response(new Uint8Array(zip), {
      headers: {
        'content-type': 'application/zip',
        'content-disposition': `attachment; filename="${filename}"`,
        'cache-control': 'private, no-store',
      },
    });
  },
});
