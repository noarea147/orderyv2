import { slugSchema } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { listVenueEvents } from '@/server/public/events';
import { findPublicVenue } from '@/server/public/venue';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary:
    'Upcoming events of a venue (next 90 days, recurring ones expanded) and the 5 latest past ones',
  tags: ['public', 'events'],
  auth: 'public',
  params: z.object({ slug: slugSchema }),
  handler: async ({ params, auth, now }) => {
    const venue = await findPublicVenue(params.slug, auth);
    return listVenueEvents(venue.id, now);
  },
});
