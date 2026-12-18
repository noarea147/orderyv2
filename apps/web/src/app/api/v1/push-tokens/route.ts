import { pushTokenSchema } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { registerPushToken, unregisterPushToken } from '@/server/public/inbox';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary:
    'Register this device for push notifications (Expo push token; moves to the current user)',
  tags: ['customer', 'notifications'],
  auth: 'user',
  body: pushTokenSchema,
  rateLimit: { name: 'push-token', limit: 30, windowSec: 600, by: 'user' },
  status: 201,
  handler: ({ user, body, now }) => registerPushToken(user.id, body, now),
});

export const DELETE = route({
  summary: 'Unregister a device (on logout)',
  tags: ['customer', 'notifications'],
  auth: 'user',
  body: z.object({ token: z.string().trim().min(10).max(300) }),
  handler: ({ user, body }) => unregisterPushToken(user.id, body.token),
});
