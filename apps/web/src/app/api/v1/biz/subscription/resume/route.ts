import { prisma } from '@ordery/db';
import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { changePlan, resolveBusiness } from '@/server/billing/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Undo a scheduled downgrade / cancellation',
  tags: ['biz:billing'],
  auth: 'user',
  body: z.object({ businessId: idSchema.optional() }).default({}),
  handler: async ({ auth, body, now }) => {
    const business = await resolveBusiness(auth, body.businessId, 'subscription:manage');
    const plan = await prisma.plan.findUniqueOrThrow({ where: { id: business.planId }, select: { code: true } });
    return changePlan(business.id, plan.code, auth, now);
  },
});
