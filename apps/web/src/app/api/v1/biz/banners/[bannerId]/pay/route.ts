import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { RATE_LIMITS, route } from '@/server/api';
import { bannerPayment, requireBanner } from '@/server/boosts/banners';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Payment of an approved banner (reuses the pending one) → init it with POST /payments/:id/init',
  tags: ['biz:banners'],
  auth: 'user',
  params: z.object({ bannerId: idSchema }),
  rateLimit: RATE_LIMITS.payments,
  handler: async ({ auth, params, user }) => {
    await requireBanner(auth, params.bannerId, 'banner:submit');
    return bannerPayment(params.bannerId, user?.id ?? null);
  },
});
