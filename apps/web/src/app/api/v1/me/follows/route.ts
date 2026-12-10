import { route } from '@/server/api';
import { listSaved, savedQuerySchema } from '@/server/public/social';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Venues I follow (same as GET /follows)',
  tags: ['account'],
  auth: 'user',
  query: savedQuerySchema,
  handler: ({ user, query, now }) =>
    listSaved('follow', user.id, query, {
      now,
      origin: query.lat != null && query.lng != null ? { lat: query.lat, lng: query.lng } : null,
    }),
});
