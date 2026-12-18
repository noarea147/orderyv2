import { prisma } from '@ordery/db';
import { idSchema, ramadanScheduleSchema } from '@ordery/shared';
import { z } from 'zod';
import { audit, requireVenueAccess, route } from '@/server/api';
import { closesNextDay, toPeriodDto, toRamadanDto } from '@/server/biz/hours';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ venueId: idSchema });

export const GET = route({
  summary:
    'Ramadan schedules of the venue and the Ramadan dates per year (admin-set, may be approximate)',
  tags: ['biz:hours'],
  auth: 'user',
  params,
  handler: async ({ auth, params }) => {
    await requireVenueAccess(auth, params.venueId, 'venue:read_private');
    const [rows, periods] = await Promise.all([
      prisma.ramadanSchedule.findMany({
        where: { venueId: params.venueId },
        orderBy: { year: 'asc' },
      }),
      prisma.ramadanPeriod.findMany({ orderBy: { year: 'asc' } }),
    ]);
    const byYear = new Map(periods.map((p) => [p.year, p]));
    return {
      items: rows.map((r) => toRamadanDto(r, byYear.get(r.year))),
      periods: periods.map(toPeriodDto),
    };
  },
});

export const PUT = route({
  summary:
    'Set the Ramadan hours of a year (they override the weekly hours during the Ramadan dates)',
  tags: ['biz:hours'],
  auth: 'user',
  params,
  body: ramadanScheduleSchema,
  handler: async ({ auth, params, body }) => {
    const venue = await requireVenueAccess(auth, params.venueId, 'hours:write');
    const data = {
      opens: body.opens,
      closes: body.closes,
      closesNextDay: closesNextDay(body.opens, body.closes),
      note: body.note ?? null,
    };
    const row = await prisma.ramadanSchedule.upsert({
      where: { venueId_year: { venueId: venue.id, year: body.year } },
      create: { venueId: venue.id, year: body.year, ...data },
      update: data,
    });
    const period = await prisma.ramadanPeriod.findUnique({ where: { year: body.year } });
    await audit(auth, 'ramadan.upsert', 'ramadan_schedule', row.id, body);
    return toRamadanDto(row, period ?? undefined);
  },
});
