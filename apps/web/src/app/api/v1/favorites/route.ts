import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { addFavorite, listSaved, savedQuerySchema } from '@/server/public/social';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'My favorite venues (venue cards, newest first)',
  tags: ['customer'],
  auth: 'user',
  query: savedQuerySchema,
  handler: ({ user, query, now }) =>
    listSaved('favorite', user.id, query, {
      now,
      origin: query.lat != null && query.lng != null ? { lat: query.lat, lng: query.lng } : null,
    }),
});

export const POST = route({
  summary: 'Add a venue to my favorites (idempotent)',
  tags: ['customer'],
  auth: 'user',
  body: z.object({ venueId: idSchema }),
  handler: ({ user, body, now }) => addFavorite(user.id, body.venueId, now),
});
