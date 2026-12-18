import { adminVenueListQuerySchema } from '@ordery/shared';
import { authorize, route } from '@/server/api';
import { listAdminVenues } from '@/server/admin/venues';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'List / search venues (name, slug, area, business, owner email) with status, verified and governorate filters',
  tags: ['admin'],
  auth: 'admin',
  query: adminVenueListQuerySchema,
  handler: async ({ auth, query }) => {
    authorize(auth, 'admin:access');
    return listAdminVenues(query);
  },
});
