import { idSchema, localeSchema, toLocale } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { swapGuideFor } from '@/server/physical-menu/swap';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary:
    'Swap Guide: per out-of-sync slot the tiles on the board → new tiles with each position to swap, tiles needed vs spare kit, refill suggestion, slots needing a reprint, layout changes',
  tags: ['biz:physical-menu'],
  auth: 'user',
  params: z.object({ orderId: idSchema }),
  query: z.object({ locale: localeSchema.optional() }),
  handler: async ({ auth, params, query, user }) =>
    swapGuideFor(auth, params.orderId, query.locale ?? toLocale(user.locale)),
});
