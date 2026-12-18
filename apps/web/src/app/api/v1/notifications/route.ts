import { notificationListQuerySchema } from '@ordery/shared';
import { route } from '@/server/api';
import { listNotifications } from '@/server/public/inbox';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'My notifications inbox (newest first; `unread=true` for unread only)',
  tags: ['customer', 'notifications'],
  auth: 'user',
  query: notificationListQuerySchema,
  handler: ({ user, query }) => listNotifications(user.id, query),
});
