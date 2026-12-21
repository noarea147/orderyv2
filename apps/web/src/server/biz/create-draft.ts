import type { Prisma } from '@ordery/db';
import type { VenueCreateInput } from '@ordery/shared';
import { assertPlanLimit, audit } from '@/server/api';
import type { AuthUser } from '@/server/auth/context';
import { generateVenueSlug, uniqueQrToken, venueSearchText } from './venues';

export async function createDraftVenue(
  tx: Prisma.TransactionClient,
  businessId: string,
  body: VenueCreateInput,
  user: AuthUser,
  now: Date,
) {
  await assertPlanLimit(businessId, 'venues', { db: tx });
  const slug = await generateVenueSlug(body.name, body.neighborhood, tx);
  const created = await tx.venue.create({
    data: {
      businessId,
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
}
