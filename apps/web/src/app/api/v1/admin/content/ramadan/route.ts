import { ramadanDatesSchema } from '@ordery/shared';
import { authorize, route } from '@/server/api';
import { upsertRamadan } from '@/server/admin/content';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const PUT = route({
  summary: 'Create or replace the Ramadan dates of a year (29–30 days; approximate flag shown to owners)',
  tags: ['admin'],
  auth: 'admin',
  body: ramadanDatesSchema,
  handler: async ({ auth, body }) => {
    authorize(auth, 'content:manage');
    return upsertRamadan(body, auth);
  },
});
