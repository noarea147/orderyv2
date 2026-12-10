import { authorize, route } from '@/server/api';
import { adminDashboard } from '@/server/admin/stats';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Admin dashboard: counts, work queues, revenue by purpose (all time, 30 days, last 6 months)',
  tags: ['admin'],
  auth: 'admin',
  handler: async ({ auth, now }) => {
    authorize(auth, 'admin:dashboard');
    return adminDashboard(now);
  },
});
