import { route } from '@/server/api';
import { exportAccount } from '@/server/public/account';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Export all my personal data (JSON download)',
  tags: ['account'],
  auth: 'user',
  rateLimit: { name: 'account-export', limit: 5, windowSec: 3600, by: 'user' },
  handler: async ({ user, now }) => {
    const data = await exportAccount(user.id, now);
    return new Response(JSON.stringify(data, null, 2), {
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'content-disposition': `attachment; filename="ordery-export-${now.toISOString().slice(0, 10)}.json"`,
        'cache-control': 'no-store',
      },
    });
  },
});
