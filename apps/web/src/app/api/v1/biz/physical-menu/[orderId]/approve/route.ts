import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { approveProof } from '@/server/physical-menu/orders';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Approve the proof (prices edited since are folded in; a changed layout needs a new proof)',
  tags: ['biz:physical-menu'],
  auth: 'user',
  params: z.object({ orderId: idSchema }),
  handler: async ({ auth, params, now }) => {
    void now;
    return approveProof(auth, params.orderId, now);
  },
});
