import { prisma } from '@ordery/db';
import { idSchema, localDateSchema, specialHoursSchema, toLocalDate } from '@ordery/shared';
import { z } from 'zod';
import { audit, requireVenueAccess, route } from '@/server/api';
import { closesNextDay, dateColumn, toSpecialDto } from '@/server/biz/hours';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ venueId: idSchema });

export const GET = route({
  summary: 'Special days (holidays, exceptional closures) between two dates (default: from today)',
  tags: ['biz:hours'],
  auth: 'user',
  params,
  query: z.object({ from: localDateSchema.optional(), to: localDateSchema.optional() }),
  handler: async ({ auth, params, query, now }) => {
    await requireVenueAccess(auth, params.venueId, 'venue:read_private');
    const rows = await prisma.specialHours.findMany({
      where: {
        venueId: params.venueId,
        date: {
          gte: dateColumn(query.from ?? toLocalDate(now)),
          ...(query.to ? { lte: dateColumn(query.to) } : {}),
        },
      },
      orderBy: { date: 'asc' },
      take: 366,
    });
    return { items: rows.map(toSpecialDto) };
  },
});

export const POST = route({
  summary:
    'Create or replace the special hours of a date (closed, or opens/closes with an optional note)',
  tags: ['biz:hours'],
  auth: 'user',
  params,
  body: specialHoursSchema,
  status: 201,
  handler: async ({ auth, params, body }) => {
    const venue = await requireVenueAccess(auth, params.venueId, 'hours:write');
    const data = {
      closed: body.closed,
      opens: body.closed ? null : (body.opens ?? null),
      closes: body.closed ? null : (body.closes ?? null),
      closesNextDay:
        !body.closed && !!body.opens && !!body.closes && closesNextDay(body.opens, body.closes),
      note: body.note ?? null,
    };
    const row = await prisma.specialHours.upsert({
      where: { venueId_date: { venueId: venue.id, date: dateColumn(body.date) } },
      create: { venueId: venue.id, date: dateColumn(body.date), ...data },
      update: data,
    });
    await audit(auth, 'special_hours.upsert', 'special_hours', row.id, body);
    return toSpecialDto(row);
  },
});
