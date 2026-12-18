import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { RATE_LIMITS, route } from '@/server/api';
import { renewSubscription, resolveBusiness } from '@/server/billing/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Renewal payment of the current paid plan (past due, or within 7 days of the period end)',
  tags: ['biz:billing'],
  auth: 'user',
  body: z.object({ businessId: idSchema.optional() }).default({}),
  rateLimit: RATE_LIMITS.payments,
  handler: async ({ auth, body, now }) => {
    const business = await resolveBusiness(auth, body.businessId, 'billing:manage');
    return renewSubscription(business.id, auth, now);
  },
});
