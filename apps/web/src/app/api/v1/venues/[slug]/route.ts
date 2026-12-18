import { slugSchema } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { getVenueDetail } from '@/server/public/venue';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Public venue profile',
  description:
    'Hours, special hours, Ramadan schedule, today status, amenities, photos, socials, ordering settings, ' +
    'branding flag; `viewer` (favorited / following / hasReviewed) for signed-in callers. Unpublished venues ' +
    'are visible to their owner, staff and admins only.',
  tags: ['public'],
  auth: 'public',
  params: z.object({ slug: slugSchema }),
  handler: ({ params, auth, now }) => getVenueDetail(params.slug, { auth, now }),
});
