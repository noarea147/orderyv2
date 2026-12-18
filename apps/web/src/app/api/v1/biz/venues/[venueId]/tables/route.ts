import { prisma } from '@ordery/db';
import { idSchema, tableCreateSchema } from '@ordery/shared';
import { z } from 'zod';
import { ApiError, audit, requireVenueAccess, route } from '@/server/api';
import { MAX_TABLES_PER_VENUE, compareLabels, toTableDto } from '@/server/biz/tables';
import { uniqueQrToken } from '@/server/biz/venues';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ venueId: idSchema });

export const GET = route({
  summary: 'All tables of the venue (natural label order) with their QR URLs',
  tags: ['biz:tables'],
  auth: 'user',
  params,
  handler: async ({ auth, params }) => {
    await requireVenueAccess(auth, params.venueId, 'table:read');
    const tables = await prisma.table.findMany({ where: { venueId: params.venueId } });
    tables.sort((a, b) => a.order - b.order || compareLabels(a.label, b.label));
    return { items: tables.map(toTableDto) };
  },
});

export const POST = route({
  summary: 'Create one table (label unique per venue, optional zone)',
  tags: ['biz:tables'],
  auth: 'user',
  params,
  body: tableCreateSchema,
  status: 201,
  handler: async ({ auth, params, body, now }) => {
    const venue = await requireVenueAccess(auth, params.venueId, 'table:write');
    const [count, exists] = await Promise.all([
      prisma.table.count({ where: { venueId: venue.id } }),
      prisma.table.findUnique({
        where: { venueId_label: { venueId: venue.id, label: body.label } },
      }),
    ]);
    if (exists)
      throw new ApiError('CONFLICT', 'A table with this label already exists', {
        details: { field: 'label' },
      });
    if (count >= MAX_TABLES_PER_VENUE) {
      throw new ApiError('CONFLICT', `A venue can have up to ${MAX_TABLES_PER_VENUE} tables`, {
        details: { limit: MAX_TABLES_PER_VENUE },
      });
    }
    const table = await prisma.table.create({
      data: {
        venueId: venue.id,
        label: body.label,
        zone: body.zone ?? null,
        qrToken: await uniqueQrToken(),
        order: count,
        createdAt: now,
      },
    });
    await audit(auth, 'table.create', 'table', table.id, body);
    return toTableDto(table);
  },
});
