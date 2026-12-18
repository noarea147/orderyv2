import { prisma } from '@ordery/db';
import { idSchema, venueSettingsSchema } from '@ordery/shared';
import { z } from 'zod';
import { assertPlanFeature, audit, diffOf, requireVenueAccess, route } from '@/server/api';
import { toSettingsDto } from '@/server/biz/venues';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ venueId: idSchema });

export const GET = route({
  summary: 'Ordering and presentation settings of a venue',
  tags: ['biz:venue'],
  auth: 'user',
  params,
  handler: async ({ auth, params }) => {
    await requireVenueAccess(auth, params.venueId, 'venue:read_private');
    return toSettingsDto(await prisma.venue.findUniqueOrThrow({ where: { id: params.venueId } }));
  },
});

export const PATCH = route({
  summary:
    'Update settings: ordering toggles (global, dine-in, pickup), min order, prep time, tax note, languages, theme color, midnight availability reset',
  tags: ['biz:venue'],
  auth: 'user',
  params,
  body: venueSettingsSchema,
  handler: async ({ auth, params, body }) => {
    const ref = await requireVenueAccess(auth, params.venueId, 'venue:settings');
    // Turning ordering on (globally or per mode) needs a plan with ordering.
    if (body.acceptOrders === true || body.acceptPickup === true) {
      await assertPlanFeature(ref.businessId, 'ordering');
    }
    const before = await prisma.venue.findUniqueOrThrow({ where: { id: ref.id } });
    const venue = await prisma.venue.update({
      where: { id: ref.id },
      data: {
        ...(body.acceptOrders !== undefined ? { acceptOrders: body.acceptOrders } : {}),
        ...(body.acceptDineIn !== undefined ? { acceptDineIn: body.acceptDineIn } : {}),
        ...(body.acceptPickup !== undefined ? { acceptPickup: body.acceptPickup } : {}),
        ...(body.taxServiceNote !== undefined
          ? { taxServiceNote: body.taxServiceNote ?? null }
          : {}),
        ...(body.minOrderMillimes !== undefined ? { minOrderMillimes: body.minOrderMillimes } : {}),
        ...(body.pickupPrepMinutes !== undefined
          ? { pickupPrepMinutes: body.pickupPrepMinutes }
          : {}),
        ...(body.languages !== undefined ? { languages: [...new Set(body.languages)] } : {}),
        ...(body.themeColor !== undefined ? { themeColor: body.themeColor } : {}),
        ...(body.resetAvailabilityAtMidnight !== undefined
          ? { resetAvailabilityAtMidnight: body.resetAvailabilityAtMidnight }
          : {}),
      },
    });
    await audit(auth, 'venue.settings', 'venue', venue.id, diffOf(toSettingsDto(before), body));
    return toSettingsDto(venue);
  },
});
