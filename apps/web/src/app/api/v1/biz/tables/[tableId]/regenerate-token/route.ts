import { prisma } from '@ordery/db';
import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { audit, route } from '@/server/api';
import { requireAccessTo } from '@/server/biz/common';
import { toTableDto } from '@/server/biz/tables';
import { uniqueQrToken } from '@/server/biz/venues';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Issue a new QR token for a table (the old printed QR stops working; reprint it)',
  tags: ['biz:tables'],
  auth: 'user',
  params: z.object({ tableId: idSchema }),
  handler: async ({ auth, params }) => {
    await requireAccessTo(auth, 'table', params.tableId, 'table:write');
    const table = await prisma.table.update({
      where: { id: params.tableId },
      data: { qrToken: await uniqueQrToken() },
    });
    await audit(auth, 'table.regenerate_token', 'table', table.id);
    return toTableDto(table);
  },
});
