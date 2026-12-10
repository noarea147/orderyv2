import { z } from 'zod';
import { authorize, route } from '@/server/api';
import { deleteRamadan } from '@/server/admin/content';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const DELETE = route({
  summary: 'Delete the Ramadan dates of a year',
  tags: ['admin'],
  auth: 'admin',
  params: z.object({ year: z.coerce.number().int().min(2000).max(2100) }),
  handler: async ({ auth, params }) => {
    authorize(auth, 'content:manage');
    return deleteRamadan(params.year, auth);
  },
});
