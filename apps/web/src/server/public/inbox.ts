/** Notifications inbox and push-token registration of the signed-in user. */
import { prisma, type PushPlatform } from '@ordery/db';
import type { NotificationDto } from '@ordery/shared';
import { decodeCursor, encodeCursor } from '../pagination';

export async function listNotifications(
  userId: string,
  query: { cursor?: string; limit: number; unread?: boolean },
): Promise<{ items: NotificationDto[]; nextCursor: string | null; unread: number }> {
  // Keyset cursor on (createdAt, id): stable while new notifications arrive.
  const after = query.cursor ? decodeCursor<{ t: string; id: string }>(query.cursor) : null;
  const rows = await prisma.notification.findMany({
    where: {
      userId,
      ...(query.unread ? { readAt: null } : {}),
      ...(after
        ? {
            OR: [
              { createdAt: { lt: new Date(after.t) } },
              { createdAt: new Date(after.t), id: { lt: after.id } },
            ],
          }
        : {}),
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: query.limit + 1,
  });
  const hasMore = rows.length > query.limit;
  const page = rows.slice(0, query.limit);
  const last = page[page.length - 1];
  return {
    items: page.map((n) => ({
      id: n.id,
      type: n.type,
      payload: (typeof n.payload === 'object' && n.payload !== null
        ? n.payload
        : {}) as NotificationDto['payload'],
      readAt: n.readAt ? n.readAt.toISOString() : null,
      createdAt: n.createdAt.toISOString(),
    })),
    nextCursor:
      hasMore && last ? encodeCursor({ t: last.createdAt.toISOString(), id: last.id }) : null,
    unread: await unreadCount(userId),
  };
}

export function unreadCount(userId: string): Promise<number> {
  return prisma.notification.count({ where: { userId, readAt: null } });
}

export async function markRead(userId: string, ids: string[] | undefined, now: Date) {
  const res = await prisma.notification.updateMany({
    where: { userId, readAt: null, ...(ids ? { id: { in: ids } } : {}) },
    data: { readAt: now },
  });
  return { updated: res.count, unread: await unreadCount(userId) };
}

export async function registerPushToken(
  userId: string,
  input: { token: string; platform: PushPlatform },
  now: Date,
) {
  const row = await prisma.pushToken.upsert({
    where: { token: input.token },
    create: { token: input.token, platform: input.platform, userId, createdAt: now },
    update: { userId, platform: input.platform },
  });
  return { id: row.id, platform: row.platform, registered: true };
}

export async function unregisterPushToken(userId: string, token: string) {
  const res = await prisma.pushToken.deleteMany({ where: { userId, token } });
  return { removed: res.count };
}
