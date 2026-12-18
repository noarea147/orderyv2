import { adminVenueUpdateSchema, idSchema, venueUpdateSchema } from '@ordery/shared';
import { z } from 'zod';
import { authorize, route } from '@/server/api';
import { adminVenueOverview, updateAdminVenue } from '@/server/admin/venues';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ venueId: idSchema });

/** Verify / suspend (reason required) / reinstate + the core profile fields. */
const adminVenuePatchSchema = adminVenueUpdateSchema.extend(
  venueUpdateSchema.pick({
    name: true,
    types: true,
    governorate: true,
    city: true,
    neighborhood: true,
    address: true,
    lat: true,
    lng: true,
    phone: true,
    whatsapp: true,
    instagram: true,
    facebook: true,
    amenities: true,
    priceLevelOverride: true,
  }).shape,
);

export const GET = route({
  summary: 'Read-only owner view of a venue (profile, menu, hours, staff, orders, reviews, boosts, physical menus, billing)',
  tags: ['admin'],
  auth: 'admin',
  params,
  handler: async ({ auth, params, now }) => {
    authorize(auth, 'venue:impersonate');
    return adminVenueOverview(params.venueId, now);
  },
});

export const PATCH = route({
  summary: 'Verify / unverify, suspend (reason required) / reinstate, or edit core fields of a venue',
  tags: ['admin'],
  auth: 'admin',
  params,
  body: adminVenuePatchSchema,
  handler: async ({ auth, params, body, now }) => {
    if (body.verified !== undefined) authorize(auth, 'venue:verify');
    if (body.status !== undefined) authorize(auth, 'venue:suspend');
    authorize(auth, 'admin:access');
    return updateAdminVenue(params.venueId, body, { actor: auth, now });
  },
});
