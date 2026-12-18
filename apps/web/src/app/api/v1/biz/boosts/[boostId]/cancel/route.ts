import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { cancelBoost, requireBoost } from '@/server/boosts/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Cancel an unpaid boost, or a paid one that has not started (payment marked refunded). 409 once running',
  tags: ['biz:boosts'],
  auth: 'user',
  params: z.object({ boostId: idSchema }),
  handler: async ({ auth, params, now }) => {
    await requireBoost(auth, params.boostId, 'boost:purchase');
    return cancelBoost(params.boostId, auth, now);
  },
});
