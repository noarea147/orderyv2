import { boostTypeSchema } from '@ordery/shared';
import { z } from 'zod';
import { authorize, route } from '@/server/api';
import { boostCapUsage, listAdminBoosts } from '@/server/admin/boosts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Boosts (filter by display status, type, venue / area) and live + scheduled boosts per placement and area vs the cap',
  tags: ['admin'],
  auth: 'admin',
  query: z.object({
    status: z.enum(['pending_payment', 'scheduled', 'live', 'ended', 'cancelled']).optional(),
    type: boostTypeSchema.optional(),
    q: z.string().trim().max(80).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(100),
  }),
  handler: async ({ auth, query, now }) => {
    authorize(auth, 'boost:admin');
    const [items, caps] = await Promise.all([listAdminBoosts(query, now), boostCapUsage(now)]);
    return { items, caps };
  },
});
