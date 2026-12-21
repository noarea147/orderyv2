import { z } from 'zod';
import { idSchema } from '@ordery/shared';
import { route, RATE_LIMITS } from '@/server/api';
import { acceptOwnerInvite } from '@/server/admin/onboarding';

export const POST = route({
  summary: 'Accept business ownership as the invited account',
  tags: ['biz:business'],
  auth: 'user',
  rateLimit: RATE_LIMITS.auth,
  body: z.object({ businessId: idSchema, token: z.string().regex(/^[a-f0-9]{64}$/) }),
  handler: ({ body, user, now }) => acceptOwnerInvite(body.businessId, body.token, user, now),
});
