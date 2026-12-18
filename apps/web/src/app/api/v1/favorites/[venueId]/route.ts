import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { removeFavorite } from '@/server/public/social';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const DELETE = route({
  summary: 'Remove a venue from my favorites (idempotent)',
  tags: ['customer'],
  auth: 'user',
  params: z.object({ venueId: idSchema }),
  handler: ({ user, params }) => removeFavorite(user.id, params.venueId),
});
