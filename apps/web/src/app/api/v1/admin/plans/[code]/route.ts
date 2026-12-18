import { planCodeSchema } from '@ordery/shared';
import { z } from 'zod';
import { authorize, route } from '@/server/api';
import { adminPlanUpdateSchema, updatePlan } from '@/server/admin/config';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const PATCH = route({
  summary: 'Update a plan: name, monthly price, limits (full PlanLimits incl. features and physical menu discount), active',
  tags: ['admin'],
  auth: 'admin',
  params: z.object({ code: planCodeSchema }),
  body: adminPlanUpdateSchema,
  handler: async ({ auth, params, body }) => {
    authorize(auth, 'plan:manage');
    return updatePlan(params.code, body, auth);
  },
});
