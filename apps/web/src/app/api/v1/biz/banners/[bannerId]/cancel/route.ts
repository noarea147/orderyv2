import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { cancelBanner, requireBanner } from '@/server/boosts/banners';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Withdraw a banner that is pending review or awaiting payment',
  tags: ['biz:banners'],
  auth: 'user',
  params: z.object({ bannerId: idSchema }),
  handler: async ({ auth, params, now }) => {
    await requireBanner(auth, params.bannerId, 'banner:submit');
    return cancelBanner(params.bannerId, auth, now);
  },
});
