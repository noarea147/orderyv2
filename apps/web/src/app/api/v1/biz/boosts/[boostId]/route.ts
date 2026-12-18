import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { getBoost, requireBoost } from '@/server/boosts/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'One boost',
  tags: ['biz:boosts'],
  auth: 'user',
  params: z.object({ boostId: idSchema }),
  handler: async ({ auth, params, now }) => {
    await requireBoost(auth, params.boostId, 'boost:read');
    return getBoost(params.boostId, now);
  },
});
