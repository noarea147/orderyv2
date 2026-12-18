import { bannerCreateSchema, idSchema } from '@ordery/shared';
import { z } from 'zod';
import { ApiError, assertPlanFeature, requireVenueAccess, route } from '@/server/api';
import { listVenueBanners, submitBanner } from '@/server/boosts/banners';
import { assertOwnImages } from '@/server/uploads';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Sponsored banner campaigns of a venue',
  tags: ['biz:banners'],
  auth: 'user',
  query: z.object({ venueId: idSchema }),
  handler: async ({ auth, query, now }) => {
    const venue = await requireVenueAccess(auth, query.venueId, 'banner:read');
    return { items: await listVenueBanners(venue.id, now) };
  },
});

export const POST = route({
  summary: 'Submit a sponsored banner (image uploaded via /uploads kind banner) → pending_review with the suggested price',
  tags: ['biz:banners'],
  auth: 'user',
  body: bannerCreateSchema,
  rateLimit: { name: 'banner-submit', limit: 20, windowSec: 3600 },
  status: 201,
  handler: async ({ auth, user, body, now }) => {
    if (!body.venueId) {
      throw new ApiError('VALIDATION_ERROR', 'venueId is required', { details: { fieldErrors: { venueId: ['required'] } } });
    }
    const venue = await requireVenueAccess(auth, body.venueId, 'banner:submit');
    await assertPlanFeature(venue.businessId, 'banners');
    await assertOwnImages([body.image], { userId: user.id, venueId: venue.id, field: 'image' });
    return submitBanner(
      {
        venueId: venue.id,
        image: body.image,
        targetUrl: body.targetUrl ?? null,
        targetVenueId: body.targetVenueId ?? null,
        placement: body.placement,
        scope: body.scope,
        startsAt: body.startsAt,
        endsAt: body.endsAt,
      },
      venue,
      auth,
      now,
    );
  },
});
