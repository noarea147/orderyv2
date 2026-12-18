import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { authorize, route } from '@/server/api';
import { adminExportUser } from '@/server/admin/users';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'GDPR export of a user (same JSON as GET /me/export), as a download',
  tags: ['admin'],
  auth: 'admin',
  params: z.object({ userId: idSchema }),
  handler: async ({ auth, params, now }) => {
    authorize(auth, 'user:export');
    const data = await adminExportUser(params.userId, { actor: auth, now });
    return new Response(JSON.stringify(data, null, 2), {
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'content-disposition': `attachment; filename="ordery-user-${params.userId}.json"`,
        'cache-control': 'no-store',
      },
    });
  },
});
