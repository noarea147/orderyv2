import { idSchema, planCodeSchema } from '@ordery/shared';
import { z } from 'zod';
import { RATE_LIMITS, route } from '@/server/api';
import { billingOverview, changePlan, resolveBusiness } from '@/server/billing/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Current plan, subscription period, usage vs limits, every plan (from the DB) with upgrade price or downgrade blockers',
  tags: ['biz:billing'],
  auth: 'user',
  query: z.object({ businessId: idSchema.optional() }),
  handler: async ({ auth, query, now }) => {
    const business = await resolveBusiness(auth, query.businessId, 'subscription:read');
    return billingOverview(business.id, now);
  },
});

export const POST = route({
  summary:
    'Change plan: upgrade → prorated Konnect payment (init it); downgrade / free → scheduled at period end (409 PLAN_LIMIT with details.issues when usage exceeds the target); same plan → resume',
  tags: ['biz:billing'],
  auth: 'user',
  body: z.object({ plan: planCodeSchema, businessId: idSchema.optional() }),
  rateLimit: RATE_LIMITS.payments,
  handler: async ({ auth, body, now }) => {
    const business = await resolveBusiness(auth, body.businessId, 'subscription:manage');
    return changePlan(business.id, body.plan, auth, now);
  },
});
