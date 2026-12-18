import { bannerReviewSchema, idSchema } from '@ordery/shared';
import { z } from 'zod';
import { authorize, route } from '@/server/api';
import { reviewBanner } from '@/server/boosts/banners';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Approve (optional final price; > 0 → owner pays by Konnect, 0 → live at once) or reject (reason required) a banner',
  tags: ['admin'],
  auth: 'admin',
  params: z.object({ bannerId: idSchema }),
  body: bannerReviewSchema,
  handler: async ({ auth, params, body, now }) => {
    authorize(auth, 'banner:approve');
    return reviewBanner(params.bannerId, body, auth, now);
  },
});
