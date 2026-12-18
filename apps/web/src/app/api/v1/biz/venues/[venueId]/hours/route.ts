import { prisma } from '@ordery/db';
import { findOverlappingDays, idSchema, toLocalDate, weeklyHoursSchema } from '@ordery/shared';
import { z } from 'zod';
import { ApiError, audit, requireVenueAccess, route } from '@/server/api';
import { loadHours } from '@/server/biz/hours';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ venueId: idSchema });

export const GET = route({
  summary: 'Weekly hours, upcoming special days, Ramadan schedules and the admin Ramadan dates',
  tags: ['biz:hours'],
  auth: 'user',
  params,
  handler: async ({ auth, params, now }) => {
    await requireVenueAccess(auth, params.venueId, 'venue:read_private');
    return loadHours(params.venueId, toLocalDate(now));
  },
});

export const PUT = route({
  summary:
    'Replace the weekly grid (several ranges per day, closesNextDay for after-midnight closing)',
  tags: ['biz:hours'],
  auth: 'user',
  params,
  body: weeklyHoursSchema,
  handler: async ({ auth, params, body, now }) => {
    const venue = await requireVenueAccess(auth, params.venueId, 'hours:write');
    const overlapping = findOverlappingDays(body.ranges);
    if (overlapping.length > 0) {
      throw new ApiError('VALIDATION_ERROR', 'Some ranges overlap', {
        details: { reason: 'overlapping_ranges', weekdays: overlapping },
      });
    }
    await prisma.$transaction([
      prisma.openingHours.deleteMany({ where: { venueId: venue.id } }),
      prisma.openingHours.createMany({
        data: body.ranges.map((r) => ({
          venueId: venue.id,
          weekday: r.weekday,
          opens: r.opens,
          closes: r.closes,
          closesNextDay: r.closesNextDay,
        })),
      }),
    ]);
    await audit(auth, 'hours.update', 'venue', venue.id, { ranges: body.ranges });
    return loadHours(venue.id, toLocalDate(now));
  },
});
