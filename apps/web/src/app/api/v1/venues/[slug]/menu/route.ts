import { slugSchema, venueMenuResponseSchema } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { requestLocale } from '@/server/public/context';
import { findPublicVenue, getVenueMenu } from '@/server/public/venue';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Menus of a venue (sections, items, variants, options, availability)',
  description:
    'Menus whose time window contains now come first (`activeNow`). Names are `{ fr, ar?, en? }`.',
  tags: ['public'],
  auth: 'public',
  params: z.object({ slug: slugSchema }),
  response: venueMenuResponseSchema,
  cacheControl: 'public, max-age=15, stale-while-revalidate=60',
  handler: async ({ params, auth, now, request }) => {
    const venue = await findPublicVenue(params.slug, auth);
    return getVenueMenu(venue.id, {
      now,
      locale: requestLocale(request, auth),
      menuUpdatedAt: venue.menuUpdatedAt,
    });
  },
});
