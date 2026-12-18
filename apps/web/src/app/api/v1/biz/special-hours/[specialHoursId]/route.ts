import { prisma } from '@ordery/db';
import { idSchema, specialHoursSchema } from '@ordery/shared';
import { z } from 'zod';
import { audit, route } from '@/server/api';
import { requireAccessTo } from '@/server/biz/common';
import { closesNextDay, dateColumn, toSpecialDto } from '@/server/biz/hours';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ specialHoursId: idSchema });

export const PUT = route({
  summary: 'Replace a special day',
  tags: ['biz:hours'],
  auth: 'user',
  params,
  body: specialHoursSchema,
  handler: async ({ auth, params, body }) => {
    await requireAccessTo(auth, 'specialHours', params.specialHoursId, 'hours:write');
    const row = await prisma.specialHours.update({
      where: { id: params.specialHoursId },
      data: {
        date: dateColumn(body.date),
        closed: body.closed,
        opens: body.closed ? null : (body.opens ?? null),
        closes: body.closed ? null : (body.closes ?? null),
        closesNextDay:
          !body.closed && !!body.opens && !!body.closes && closesNextDay(body.opens, body.closes),
        note: body.note ?? null,
      },
    });
    await audit(auth, 'special_hours.update', 'special_hours', row.id, body);
    return toSpecialDto(row);
  },
});

export const DELETE = route({
  summary: 'Delete a special day',
  tags: ['biz:hours'],
  auth: 'user',
  params,
  handler: async ({ auth, params }) => {
    await requireAccessTo(auth, 'specialHours', params.specialHoursId, 'hours:write');
    await prisma.specialHours.delete({ where: { id: params.specialHoursId } });
    await audit(auth, 'special_hours.delete', 'special_hours', params.specialHoursId);
    return undefined;
  },
});
