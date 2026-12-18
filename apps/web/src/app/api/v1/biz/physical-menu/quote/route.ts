import { physicalMenuCreateSchema } from '@ordery/shared';
import { route } from '@/server/api';
import { quotePhysicalMenu } from '@/server/physical-menu/orders';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary:
    'Live quote of a physical menu: fits / too many items, short format possible, slot width, digit kit (+ spares) and the server-side price with plan discount',
  tags: ['biz:physical-menu'],
  auth: 'user',
  body: physicalMenuCreateSchema,
  rateLimit: { name: 'physical-menu-quote', limit: 120, windowSec: 60 },
  handler: async ({ auth, body }) => quotePhysicalMenu(auth, body),
});
