import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { changePlan, resolveBusiness } from '@/server/billing/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Cancel the paid plan at the end of the period (switches to free then)',
  tags: ['biz:billing'],
  auth: 'user',
  body: z.object({ businessId: idSchema.optional() }).default({}),
  handler: async ({ auth, body, now }) => {
    const business = await resolveBusiness(auth, body.businessId, 'subscription:manage');
    return changePlan(business.id, 'free', auth, now);
  },
});
