import { authorize, route } from '@/server/api';
import { adminConfig } from '@/server/admin/config';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Plans (prices, limits, business counts), boost / physical menu pricing, banner pricing and the defaults',
  tags: ['admin'],
  auth: 'admin',
  handler: async ({ auth }) => {
    authorize(auth, 'pricing:manage');
    return adminConfig();
  },
});
