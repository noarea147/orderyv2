import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { unfollow } from '@/server/public/social';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const DELETE = route({
  summary: 'Unfollow a venue (idempotent)',
  tags: ['customer'],
  auth: 'user',
  params: z.object({ venueId: idSchema }),
  handler: ({ user, params }) => unfollow(user.id, params.venueId),
});
