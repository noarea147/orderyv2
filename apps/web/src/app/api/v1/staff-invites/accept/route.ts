import { idSchema, staffAcceptSchema, staffRoleSchema } from '@ordery/shared';
import { z } from 'zod';
import { RATE_LIMITS, route } from '@/server/api';
import { acceptInvite } from '@/server/staff-invites';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Accept a staff invitation (the signed-in user joins the venue with the invited role)',
  tags: ['staff'],
  auth: 'user',
  rateLimit: RATE_LIMITS.auth,
  body: staffAcceptSchema,
  response: z.object({
    venue: z.object({ id: idSchema, name: z.string(), slug: z.string() }),
    role: staffRoleSchema,
  }),
  handler: ({ body, user, now }) => acceptInvite(body.token, user, now),
});
