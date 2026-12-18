import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { follow, listSaved, savedQuerySchema } from '@/server/public/social';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Venues I follow (venue cards, newest first)',
  tags: ['customer'],
  auth: 'user',
  query: savedQuerySchema,
  handler: ({ user, query, now }) =>
    listSaved('follow', user.id, query, {
      now,
      origin: query.lat != null && query.lng != null ? { lat: query.lat, lng: query.lng } : null,
    }),
});

export const POST = route({
  summary: 'Follow a venue (new events and promos are notified; idempotent)',
  tags: ['customer'],
  auth: 'user',
  body: z.object({ venueId: idSchema }),
  handler: ({ user, body, now }) => follow(user.id, body.venueId, now),
});
