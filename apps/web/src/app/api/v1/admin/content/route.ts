import { authorize, route } from '@/server/api';
import { getCatalog } from '@/server/admin/content';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Every content list, inactive entries included: governorates, neighborhoods, amenities, venue types, Ramadan dates',
  tags: ['admin'],
  auth: 'admin',
  handler: async ({ auth }) => {
    authorize(auth, 'content:manage');
    return getCatalog({ fresh: true });
  },
});
