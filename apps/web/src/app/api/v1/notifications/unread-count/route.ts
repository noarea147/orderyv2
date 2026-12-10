import { route } from '@/server/api';
import { unreadCount } from '@/server/public/inbox';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Number of unread notifications (badge)',
  tags: ['customer', 'notifications'],
  auth: 'user',
  handler: async ({ user }) => ({ unread: await unreadCount(user.id) }),
});
