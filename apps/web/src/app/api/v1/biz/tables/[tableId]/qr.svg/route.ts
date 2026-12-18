import { prisma } from '@ordery/db';
import { idSchema, qrUrl, queryBoolean } from '@ordery/shared';
import { z } from 'zod';
import { env, route } from '@/server/api';
import { requireAccessTo } from '@/server/biz/common';
import { qrSvgResponse, safeFilename } from '@/server/biz/tables';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'QR code of one table as SVG; ?download=1 for an attachment',
  tags: ['biz:tables'],
  auth: 'user',
  params: z.object({ tableId: idSchema }),
  query: z.object({ download: queryBoolean }),
  handler: async ({ auth, params, query }) => {
    await requireAccessTo(auth, 'table', params.tableId, 'table:read');
    const table = await prisma.table.findUniqueOrThrow({
      where: { id: params.tableId },
      select: { label: true, qrToken: true, venue: { select: { slug: true } } },
    });
    return qrSvgResponse(
      qrUrl(env.appUrl, table.qrToken),
      `${safeFilename(table.venue.slug)}-${safeFilename(table.label)}.svg`,
      query.download ?? false,
    );
  },
});
