import { prisma } from '@ordery/db';
import { venueCreateSchema } from '@ordery/shared';
import { ApiError, requireBusinessAccess, route } from '@/server/api';
import { toBizVenueDto } from '@/server/biz/venues';
import { createDraftVenue } from '@/server/biz/create-draft';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Venues the caller can manage (owner or staff), for the venue switcher',
  tags: ['biz:venue'],
  auth: 'user',
  handler: async ({ auth }) => {
    const roles = new Map(auth.memberships.venues.map((v) => [v.id, v.role]));
    const venues = await prisma.venue.findMany({
      where: { id: { in: [...roles.keys()] } },
      orderBy: [{ name: 'asc' }],
    });
    return { items: venues.map((v) => toBizVenueDto(v, roles.get(v.id) ?? null)) };
  },
});

export const POST = route({
  summary: 'Create a venue (draft) with its general QR code and an empty default menu',
  tags: ['biz:venue'],
  auth: 'user',
  body: venueCreateSchema,
  status: 201,
  rateLimit: { limit: 20, windowSec: 3600 },
  handler: async ({ auth, user, body, now }) => {
    const businessId = body.businessId ?? auth.memberships.businesses[0]?.id;
    if (!businessId) {
      throw new ApiError('BAD_REQUEST', 'Create your business first', {
        details: { reason: 'no_business' },
      });
    }
    const business = await requireBusinessAccess(auth, businessId, 'venue:create');
    const venue = await prisma.$transaction((tx) => createDraftVenue(tx, business.id, body, user, now));
    return toBizVenueDto(venue, 'owner');
  },
});
