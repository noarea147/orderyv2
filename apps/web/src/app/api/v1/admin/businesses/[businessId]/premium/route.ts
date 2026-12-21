import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { setAdminTrial } from '@/server/billing/service';

export const POST = route({
  summary: 'Start or stop one complimentary month of Premium',
  tags: ['admin'],
  auth: 'admin',
  params: z.object({ businessId: idSchema }),
  body: z.object({ enabled: z.boolean() }),
  handler: ({ params, body, auth, now }) =>
    setAdminTrial(params.businessId, body.enabled, auth, now),
});
