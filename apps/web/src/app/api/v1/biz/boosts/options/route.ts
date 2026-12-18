import { prisma } from '@ordery/db';
import { BOOST_DURATIONS_DAYS, BOOST_TYPES, idSchema, quoteBoost } from '@ordery/shared';
import { z } from 'zod';
import { requireVenueAccess, route } from '@/server/api';
import { boostPricing, freeMonthlyBoostState } from '@/server/boosts/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'What the boost buy flow needs: venue area, price grid (neighborhood / governorate), caps, upcoming events, free monthly boost',
  tags: ['biz:boosts'],
  auth: 'user',
  query: z.object({ venueId: idSchema }),
  handler: async ({ auth, query, now }) => {
    const venue = await requireVenueAccess(auth, query.venueId, 'boost:read');
    const [row, pricing, perk, events] = await Promise.all([
      prisma.venue.findUniqueOrThrow({
        where: { id: venue.id },
        select: { name: true, governorate: true, neighborhood: true, city: true, status: true },
      }),
      boostPricing(),
      freeMonthlyBoostState(venue.businessId, now),
      prisma.event.findMany({
        where: { venueId: venue.id, status: 'published', OR: [{ endsAt: { gt: now } }, { rrule: { not: null } }] },
        orderBy: { startsAt: 'asc' },
        take: 30,
        select: { id: true, title: true, startsAt: true, rrule: true },
      }),
    ]);
    const prices = BOOST_TYPES.map((type) => ({
      type,
      cap: pricing.caps[type],
      durations: BOOST_DURATIONS_DAYS.map((durationDays) => ({
        durationDays,
        neighborhoodMillimes: quoteBoost({ type, scopeKind: 'neighborhood', durationDays }, pricing).priceMillimes,
        governorateMillimes: quoteBoost({ type, scopeKind: 'governorate', durationDays }, pricing).priceMillimes,
      })),
    }));
    return {
      venue: { id: venue.id, ...row },
      prices,
      freeMonthlyBoost: { days: perk.days, available: perk.available },
      events: events.map((e) => ({ id: e.id, title: e.title, startsAt: e.startsAt.toISOString(), recurring: !!e.rrule })),
    };
  },
});
