import { reviewListQuerySchema, slugSchema } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { requestLocale } from '@/server/public/context';
import { listVenueReviews } from '@/server/public/reviews';
import { findPublicVenue } from '@/server/public/venue';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Visible reviews of a venue with summary (distribution, sub-ratings) and owner replies',
  description:
    'Sort recent|helpful|rating_high|rating_low, `withPhotos`, `rating`. The summary is included on the first ' +
    'page only. Signed-in callers also get `myReview` (whatever its moderation status) and `markedHelpful`.',
  tags: ['public', 'reviews'],
  auth: 'public',
  params: z.object({ slug: slugSchema }),
  query: reviewListQuerySchema,
  handler: async ({ params, query, auth, request }) => {
    const venue = await findPublicVenue(params.slug, auth);
    return listVenueReviews(venue.id, query, {
      locale: requestLocale(request, auth),
      viewerId: auth.user?.id ?? null,
      withSummary: !query.cursor,
    });
  },
});
