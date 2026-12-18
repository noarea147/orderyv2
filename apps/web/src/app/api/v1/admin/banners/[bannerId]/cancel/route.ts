import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { authorize, route } from '@/server/api';
import { refundBannerPayments } from '@/server/admin/boosts';
import { cancelBanner } from '@/server/boosts/banners';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Cancel a banner (any status before it ends); `refund: true` also refunds its paid payment',
  tags: ['admin'],
  auth: 'admin',
  params: z.object({ bannerId: idSchema }),
  body: z.object({ refund: z.boolean().default(false), reason: z.string().trim().max(300).nullish() }),
  handler: async ({ auth, params, body, now }) => {
    authorize(auth, 'banner:approve');
    const banner = await cancelBanner(params.bannerId, auth, now, { admin: true });
    const refunds = body.refund ? await refundBannerPayments(params.bannerId, { actor: auth, reason: body.reason, now }) : [];
    return { banner, refunds };
  },
});
