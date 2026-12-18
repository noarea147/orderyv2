import { boostCreateSchema, idSchema } from '@ordery/shared';
import { z } from 'zod';
import { RATE_LIMITS, assertPlanFeature, requireVenueAccess, route } from '@/server/api';
import { createBoost, listBoosts } from '@/server/boosts/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Boosts of a venue (live first) with their display status and counters',
  tags: ['biz:boosts'],
  auth: 'user',
  query: z.object({ venueId: idSchema }),
  handler: async ({ auth, query, now }) => {
    const venue = await requireVenueAccess(auth, query.venueId, 'boost:read');
    return { items: await listBoosts(venue.id, now) };
  },
});

export const POST = route({
  summary:
    'Book a boost: re-checks the cap under a lock (409 BOOST_CAP_REACHED + details.nextAvailableStart), applies the premium free monthly boost, returns the Konnect payment to init',
  tags: ['biz:boosts'],
  auth: 'user',
  body: boostCreateSchema,
  rateLimit: RATE_LIMITS.payments,
  status: 201,
  handler: async ({ auth, body, user, now }) => {
    const venue = await requireVenueAccess(auth, body.venueId, 'boost:purchase');
    await assertPlanFeature(venue.businessId, 'boosts');
    return createBoost(
      {
        venueId: venue.id,
        type: body.type,
        scope: body.scope,
        durationDays: body.durationDays,
        startsAt: body.startsAt,
        eventId: body.eventId ?? null,
      },
      { userId: user?.id ?? null, auth },
      now,
    );
  },
});
