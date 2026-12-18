import { prisma } from '@ordery/db';
import { idSchema, tableUpdateSchema } from '@ordery/shared';
import { z } from 'zod';
import { ApiError, audit, route } from '@/server/api';
import { requireAccessTo } from '@/server/biz/common';
import { toTableDto } from '@/server/biz/tables';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ tableId: idSchema });

export const PATCH = route({
  summary: 'Rename a table or change its zone (the QR code stays the same)',
  tags: ['biz:tables'],
  auth: 'user',
  params,
  body: tableUpdateSchema,
  handler: async ({ auth, params, body }) => {
    const venue = await requireAccessTo(auth, 'table', params.tableId, 'table:write');
    if (body.label) {
      const clash = await prisma.table.findFirst({
        where: { venueId: venue.id, label: body.label, id: { not: params.tableId } },
      });
      if (clash)
        throw new ApiError('CONFLICT', 'A table with this label already exists', {
          details: { field: 'label' },
        });
    }
    const table = await prisma.table.update({
      where: { id: params.tableId },
      data: {
        ...(body.label !== undefined ? { label: body.label } : {}),
        ...(body.zone !== undefined ? { zone: body.zone ?? null } : {}),
      },
    });
    await audit(auth, 'table.update', 'table', table.id, body);
    return toTableDto(table);
  },
});

export const DELETE = route({
  summary: 'Delete a table (its printed QR code stops working; past orders keep their history)',
  tags: ['biz:tables'],
  auth: 'user',
  params,
  handler: async ({ auth, params }) => {
    await requireAccessTo(auth, 'table', params.tableId, 'table:write');
    const active = await prisma.order.count({
      where: {
        tableId: params.tableId,
        status: { in: ['pending', 'accepted', 'preparing', 'ready'] },
      },
    });
    if (active > 0) {
      throw new ApiError('CONFLICT', 'This table has orders in progress', {
        details: { reason: 'active_orders', count: active },
      });
    }
    // Past orders and analytics keep their rows (tableId → null).
    await prisma.table.delete({ where: { id: params.tableId } });
    await audit(auth, 'table.delete', 'table', params.tableId);
    return undefined;
  },
});
