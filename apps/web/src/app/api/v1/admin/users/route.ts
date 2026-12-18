import { adminUserListQuerySchema } from '@ordery/shared';
import { z } from 'zod';
import { authorize, route } from '@/server/api';
import { listAdminUsers } from '@/server/admin/users';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Search users (name, email, phone, id) with role, banned and kind (owner / staff / customer) filters',
  tags: ['admin'],
  auth: 'admin',
  query: adminUserListQuerySchema.extend({ kind: z.enum(['owner', 'staff', 'customer']).optional() }),
  handler: async ({ auth, query }) => {
    authorize(auth, 'user:read');
    return listAdminUsers(query);
  },
});
