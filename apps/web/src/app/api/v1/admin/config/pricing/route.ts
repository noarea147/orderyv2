import { authorize, route } from '@/server/api';
import { adminPricingSchema, updatePricing } from '@/server/admin/config';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const PUT = route({
  summary: 'Replace the pricing config: boost prices per type and duration, governorate multiplier, caps; physical menu tile price, shipping, spare kit, size and material multipliers',
  tags: ['admin'],
  auth: 'admin',
  body: adminPricingSchema,
  handler: async ({ auth, body }) => {
    authorize(auth, 'pricing:manage');
    return updatePricing(body, auth);
  },
});
