import { boostQuoteSchema } from '@ordery/shared';
import { requireVenueAccess, route } from '@/server/api';
import { quote } from '@/server/boosts/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary:
    'Live boost quote: price from the pricing config (premium perk applied), cap / next available start for the placement + area, estimated reach',
  tags: ['biz:boosts'],
  auth: 'user',
  body: boostQuoteSchema,
  rateLimit: { name: 'boost-quote', limit: 120, windowSec: 60 },
  handler: async ({ auth, body, now }) => {
    const venue = await requireVenueAccess(auth, body.venueId, 'boost:read');
    return quote(
      {
        venueId: venue.id,
        type: body.type,
        scope: body.scope,
        durationDays: body.durationDays,
        startsAt: body.startsAt,
        eventId: body.eventId ?? null,
      },
      now,
    );
  },
});
