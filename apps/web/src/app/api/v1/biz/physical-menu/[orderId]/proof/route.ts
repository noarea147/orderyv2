import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { generateProof } from '@/server/physical-menu/orders';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Generate the proof: price slots from the digital menu, print-ready menu PDF and tile sheet PDF',
  tags: ['biz:physical-menu'],
  auth: 'user',
  params: z.object({ orderId: idSchema }),
  handler: async ({ auth, params, now }) => {
    void now;
    return generateProof(auth, params.orderId, now);
  },
});
