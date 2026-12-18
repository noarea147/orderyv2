import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { RATE_LIMITS, route } from '@/server/api';
import { boostPayment, requireBoost } from '@/server/boosts/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Payment of an unpaid boost (reuses the pending one) → init it with POST /payments/:id/init',
  tags: ['biz:boosts'],
  auth: 'user',
  params: z.object({ boostId: idSchema }),
  rateLimit: RATE_LIMITS.payments,
  handler: async ({ auth, params, user, now }) => {
    await requireBoost(auth, params.boostId, 'boost:purchase');
    return boostPayment(params.boostId, user?.id ?? null, now);
  },
});
