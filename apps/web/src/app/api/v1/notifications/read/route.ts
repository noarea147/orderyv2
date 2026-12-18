import { notificationReadSchema } from '@ordery/shared';
import { route } from '@/server/api';
import { markRead } from '@/server/public/inbox';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Mark notifications as read (omit `ids` to mark everything as read)',
  tags: ['customer', 'notifications'],
  auth: 'user',
  body: notificationReadSchema,
  handler: ({ user, body, now }) => markRead(user.id, body.ids, now),
});
