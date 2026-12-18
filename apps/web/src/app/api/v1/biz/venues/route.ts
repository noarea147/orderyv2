import { prisma } from '@ordery/db';
import { venueCreateSchema } from '@ordery/shared';
import { ApiError, assertPlanLimit, audit, requireBusinessAccess, route } from '@/server/api';
import {
  toBizVenueDto,
  generateVenueSlug,
  uniqueQrToken,
  venueSearchText,
} from '@/server/biz/venues';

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
    const venue = await prisma.$transaction(async (tx) => {
      await assertPlanLimit(business.id, 'venues', { db: tx });
      const slug = await generateVenueSlug(body.name, body.neighborhood, tx);
      const created = await tx.venue.create({
        data: {
          businessId: business.id,
          slug,
          name: body.name,
          types: body.types,
          description: body.description ?? undefined,
          governorate: body.governorate,
          city: body.city,
          neighborhood: body.neighborhood,
          address: body.address,
          lat: body.lat,
          lng: body.lng,
          phone: body.phone ?? null,
          whatsapp: body.whatsapp ?? null,
          instagram: body.instagram ?? null,
          facebook: body.facebook ?? null,
          amenities: body.amenities,
          qrToken: await uniqueQrToken(tx),
          searchText: venueSearchText(body),
          status: 'draft',
          createdAt: now,
        },
      });
      await tx.menu.create({
        data: { venueId: created.id, name: 'Menu', isDefault: true, order: 0 },
      });
      await audit(user, 'venue.create', 'venue', created.id, { name: body.name, slug }, tx);
      return created;
    });
    return toBizVenueDto(venue, 'owner');
  },
});
