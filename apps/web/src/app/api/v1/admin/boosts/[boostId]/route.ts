import { adminBoostActionSchema, idSchema } from '@ordery/shared';
import { z } from 'zod';
import { authorize, route } from '@/server/api';
import { adminBoostAction } from '@/server/admin/boosts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Cancel a boost (live ones end now) or cancel + refund its payment through the payment provider',
  tags: ['admin'],
  auth: 'admin',
  params: z.object({ boostId: idSchema }),
  body: adminBoostActionSchema,
  handler: async ({ auth, params, body, now }) => {
    authorize(auth, 'boost:admin');
    return adminBoostAction(params.boostId, body, { actor: auth, now });
  },
});
