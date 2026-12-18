import { idSchema, localeSchema, markSyncedSchema, toLocale } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { markSynced } from '@/server/physical-menu/swap';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: '"I updated the physical menu": the selected (default: all) out-of-sync slots now show the digital price; spare kit updated',
  tags: ['biz:physical-menu'],
  auth: 'user',
  params: z.object({ orderId: idSchema }),
  query: z.object({ locale: localeSchema.optional() }),
  body: markSyncedSchema,
  handler: async ({ auth, params, body, query, user, now }) =>
    markSynced(auth, params.orderId, body.slotIds, now, query.locale ?? toLocale(user.locale)),
});
