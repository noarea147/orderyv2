import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { inviteSchema, issueOwnerInvite } from '@/server/admin/onboarding';

export const POST = route({
  summary: 'Replace the pending owner invitation',
  tags: ['admin'],
  auth: 'admin',
  params: z.object({ businessId: idSchema }),
  body: inviteSchema,
  rateLimit: { limit: 10, windowSec: 3600 },
  handler: ({ body, user, params, now }) => issueOwnerInvite(params.businessId, body, user, now),
});
