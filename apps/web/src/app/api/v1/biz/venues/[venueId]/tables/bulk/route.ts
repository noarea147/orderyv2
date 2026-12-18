import { prisma } from '@ordery/db';
import { idSchema, tableBulkCreateSchema } from '@ordery/shared';
import { z } from 'zod';
import { ApiError, audit, requireVenueAccess, route } from '@/server/api';
import { MAX_TABLES_PER_VENUE, bulkLabels, toTableDto } from '@/server/biz/tables';
import { uniqueQrToken } from '@/server/biz/venues';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary:
    'Bulk-create tables: prefix + number range (e.g. T1–T30) in a zone. Existing labels are skipped',
  tags: ['biz:tables'],
  auth: 'user',
  params: z.object({ venueId: idSchema }),
  body: tableBulkCreateSchema,
  status: 201,
  handler: async ({ auth, params, body, now }) => {
    const venue = await requireVenueAccess(auth, params.venueId, 'table:write');
    const labels = bulkLabels(body.prefix, body.from, body.to);
    const existing = await prisma.table.findMany({
      where: { venueId: venue.id },
      select: { label: true },
    });
    const taken = new Set(existing.map((t) => t.label.toLowerCase()));
    const fresh = labels.filter((l) => !taken.has(l.toLowerCase()));
    if (existing.length + fresh.length > MAX_TABLES_PER_VENUE) {
      throw new ApiError('CONFLICT', `A venue can have up to ${MAX_TABLES_PER_VENUE} tables`, {
        details: { limit: MAX_TABLES_PER_VENUE, current: existing.length },
      });
    }
    const data = [];
    for (const [i, label] of fresh.entries()) {
      data.push({
        venueId: venue.id,
        label,
        zone: body.zone ?? null,
        qrToken: await uniqueQrToken(),
        order: existing.length + i,
        createdAt: now,
      });
    }
    if (data.length > 0) await prisma.table.createMany({ data });
    const created = await prisma.table.findMany({
      where: { venueId: venue.id, label: { in: fresh } },
      orderBy: { order: 'asc' },
    });
    await audit(auth, 'table.bulk_create', 'venue', venue.id, { ...body, created: fresh.length });
    return {
      created: created.map(toTableDto),
      skipped: labels.filter((l) => taken.has(l.toLowerCase())),
    };
  },
});
