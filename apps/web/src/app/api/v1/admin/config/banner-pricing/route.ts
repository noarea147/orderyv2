import { authorize, route } from '@/server/api';
import { bannerPricingSchema, updateBannerPricing } from '@/server/admin/config';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const PUT = route({
  summary: 'Replace the suggested banner prices (per day and placement, governorate multiplier)',
  tags: ['admin'],
  auth: 'admin',
  body: bannerPricingSchema,
  handler: async ({ auth, body }) => {
    authorize(auth, 'pricing:manage');
    return updateBannerPricing(body, auth);
  },
});
