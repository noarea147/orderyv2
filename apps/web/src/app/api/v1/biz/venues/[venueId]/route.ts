import { Prisma, prisma } from '@ordery/db';
import { idSchema, venueUpdateSchema } from '@ordery/shared';
import { z } from 'zod';
import { ApiError, audit, diffOf, requireVenueAccess, route } from '@/server/api';
import { roleAt } from '@/server/biz/common';
import { toBizVenueDto, venueSearchText } from '@/server/biz/venues';
import { assertOwnImages } from '@/server/uploads';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ venueId: idSchema });

export const GET = route({
  summary: 'Venue profile and settings (dashboard view)',
  tags: ['biz:venue'],
  auth: 'user',
  params,
  handler: async ({ auth, params }) => {
    await requireVenueAccess(auth, params.venueId, 'venue:read_private');
    const venue = await prisma.venue.findUniqueOrThrow({ where: { id: params.venueId } });
    return toBizVenueDto(venue, roleAt(auth, venue.id));
  },
});

export const PATCH = route({
  summary:
    'Update the venue profile (name, types, address, map pin, socials, amenities, logo, cover, price level override)',
  tags: ['biz:venue'],
  auth: 'user',
  params,
  body: venueUpdateSchema,
  handler: async ({ auth, user, params, body }) => {
    await requireVenueAccess(auth, params.venueId, 'venue:update');
    const before = await prisma.venue.findUniqueOrThrow({ where: { id: params.venueId } });
    const own = { userId: user.id, venueId: before.id };
    await assertOwnImages([body.coverImage], { ...own, previous: [before.coverImage], field: 'coverImage' });
    await assertOwnImages([body.logo], { ...own, previous: [before.logo], field: 'logo' });
    const name = body.name ?? before.name;
    const neighborhood = body.neighborhood ?? before.neighborhood;
    const city = body.city ?? before.city;
    const data = {
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.types !== undefined ? { types: body.types } : {}),
      ...(body.description !== undefined ? { description: body.description ?? undefined } : {}),
      ...(body.governorate !== undefined ? { governorate: body.governorate } : {}),
      ...(body.city !== undefined ? { city: body.city } : {}),
      ...(body.neighborhood !== undefined ? { neighborhood: body.neighborhood } : {}),
      ...(body.address !== undefined ? { address: body.address } : {}),
      ...(body.lat !== undefined ? { lat: body.lat } : {}),
      ...(body.lng !== undefined ? { lng: body.lng } : {}),
      ...(body.phone !== undefined ? { phone: body.phone ?? null } : {}),
      ...(body.whatsapp !== undefined ? { whatsapp: body.whatsapp ?? null } : {}),
      ...(body.instagram !== undefined ? { instagram: body.instagram ?? null } : {}),
      ...(body.facebook !== undefined ? { facebook: body.facebook ?? null } : {}),
      ...(body.amenities !== undefined ? { amenities: body.amenities } : {}),
      ...(body.priceLevelOverride !== undefined
        ? { priceLevelOverride: body.priceLevelOverride ?? null }
        : {}),
      ...(body.coverImage !== undefined ? { coverImage: body.coverImage ?? undefined } : {}),
      ...(body.logo !== undefined ? { logo: body.logo ?? undefined } : {}),
    };
    const clearJson = {
      ...(body.description === null ? { description: Prisma.DbNull } : {}),
      ...(body.coverImage === null ? { coverImage: Prisma.DbNull } : {}),
      ...(body.logo === null ? { logo: Prisma.DbNull } : {}),
    };
    const venue = await prisma.venue.update({
      where: { id: params.venueId },
      data: { ...data, ...clearJson, searchText: venueSearchText({ name, neighborhood, city }) },
    });
    await audit(
      auth,
      'venue.update',
      'venue',
      venue.id,
      diffOf(before as Record<string, unknown>, body),
    );
    return toBizVenueDto(venue, roleAt(auth, venue.id));
  },
});

export const DELETE = route({
  summary: 'Delete a venue and everything under it (owner). Requires ?confirm=<slug>',
  tags: ['biz:venue'],
  auth: 'user',
  params,
  query: z.object({ confirm: z.string().optional() }),
  handler: async ({ auth, params, query }) => {
    const venue = await requireVenueAccess(auth, params.venueId, 'venue:delete');
    if (query.confirm !== venue.slug) {
      throw new ApiError('BAD_REQUEST', 'Type the venue slug to confirm the deletion', {
        details: { reason: 'confirmation_required', expected: 'slug' },
      });
    }
    await prisma.venue.delete({ where: { id: venue.id } });
    await audit(auth, 'venue.delete', 'venue', venue.id, { name: venue.name, slug: venue.slug });
    return undefined;
  },
});
