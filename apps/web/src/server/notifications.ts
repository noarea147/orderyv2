/**
 * `notify()` — one call to tell a user something: writes the in-app `Notification` row, pushes it
 * live to their open tabs (SSE channel `user:<id>`), and optionally sends a push and/or an email.
 */
import { isPhoneEmail } from '@/server/auth/phone-email';
import { prisma, type NotificationType, type Prisma } from '@ordery/db';
import { toLocale, type Locale } from '@ordery/shared';
import { sendEmail } from './email';
import { renderEmail, type EmailContent } from './email/template';
import { log } from './logger';
import { sendPush, type PushMessage } from './push';
import { channels, publish } from './sse';

/** Stored in `Notification.payload` (see `notificationDtoSchema` of `@ordery/shared`). */
export interface NotificationPayload {
  /** i18n key of the title, e.g. `notifications.orderReady`; clients render it in their locale. */
  titleKey?: string;
  params?: Record<string, string | number>;
  /** Pre-rendered fallback (in the recipient's locale) for clients that do not know the key. */
  title?: string;
  body?: string;
  venueSlug?: string;
  orderId?: string;
  eventId?: string;
  reviewId?: string;
  physicalMenuOrderId?: string;
  /** In-app link (web path or `ordery://` deep link). */
  url?: string;
}

/** Which `User.notificationPrefs` switch governs each type (absent = always sent). */
const PREF_OF: Partial<Record<NotificationType, 'orders' | 'events' | 'replies'>> = {
  order_status: 'orders',
  order_new: 'orders',
  event_new: 'events',
  promo_new: 'events',
  review_reply: 'replies',
  review_new: 'replies',
};

export interface NotifyChannels {
  /** Send a push to the user's devices. `true` reuses `payload.title` / `payload.body`. */
  push?: boolean | PushMessage;
  /**
   * Send an email. Pass the content (title, paragraphs, CTA); the layout and locale are handled.
   * `subject` defaults to the title.
   */
  email?: Omit<EmailContent, 'locale'> & { subject?: string };
}

export interface NotifyResult {
  notificationId: string | null;
  pushed: number;
  emailed: boolean;
}

function prefEnabled(prefs: unknown, key: 'orders' | 'events' | 'replies' | undefined): boolean {
  if (!key || typeof prefs !== 'object' || prefs === null) return true;
  return (prefs as Record<string, unknown>)[key] !== false;
}

/**
 * Notifies one user. Never throws (failures are logged): notifications must not break the action
 * that triggers them. The in-app row is always written; push / email respect the user's
 * notification preferences for the type.
 *
 *   await notify(order.userId, 'order_status', {
 *     titleKey: 'notifications.orderReady', params: { number: order.number },
 *     title: t('notifications.orderReady', { number: order.number }), orderId: order.id,
 *   }, { push: true });
 */
export async function notify(
  userId: string,
  type: NotificationType,
  payload: NotificationPayload,
  options: NotifyChannels = {},
): Promise<NotifyResult> {
  const result: NotifyResult = { notificationId: null, pushed: 0, emailed: false };
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, locale: true, notificationPrefs: true, banned: true },
    });
    if (!user) return result;

    const row = await prisma.notification.create({
      data: { userId, type, payload: payload as unknown as Prisma.InputJsonValue },
    });
    result.notificationId = row.id;
    publish(channels.user(userId), 'notification', {
      id: row.id,
      type,
      payload,
      readAt: null,
      createdAt: row.createdAt.toISOString(),
    });

    const wanted = prefEnabled(user.notificationPrefs, PREF_OF[type]);
    if (options.push && wanted) {
      const message: PushMessage =
        options.push === true
          ? {
              title: payload.title ?? '',
              body: payload.body ?? '',
              data: {
                type,
                notificationId: row.id,
                ...(payload.url ? { url: payload.url } : {}),
                ...(payload.orderId ? { orderId: payload.orderId } : {}),
                ...(payload.venueSlug ? { venueSlug: payload.venueSlug } : {}),
                ...(payload.eventId ? { eventId: payload.eventId } : {}),
              },
            }
          : options.push;
      if (message.title || message.body) result.pushed = (await sendPush(userId, message)).sent;
    }

    const isPlaceholderEmail = isPhoneEmail(user.email);
    if (options.email && wanted && !isPlaceholderEmail) {
      const locale: Locale = toLocale(user.locale);
      const { subject, ...content } = options.email;
      const sent = await sendEmail({
        to: user.email,
        subject: subject ?? content.title,
        ...renderEmail({ ...content, locale }),
      });
      result.emailed = sent.ok;
    }
  } catch (error) {
    log().error({ err: error, userId, type }, 'notify failed');
  }
  return result;
}

/** `notify()` for several users (followers of a venue, staff of a venue…), in small batches. */
export async function notifyMany(
  userIds: string[],
  type: NotificationType,
  payload: NotificationPayload | ((userId: string) => NotificationPayload),
  options: NotifyChannels = {},
): Promise<{ notified: number }> {
  const unique = [...new Set(userIds)];
  let notified = 0;
  for (let i = 0; i < unique.length; i += 20) {
    const batch = unique.slice(i, i + 20);
    const results = await Promise.all(
      batch.map((id) => notify(id, type, typeof payload === 'function' ? payload(id) : payload, options)),
    );
    notified += results.filter((r) => r.notificationId).length;
  }
  return { notified };
}

/** Users to alert about venue activity: the business owner plus staff with the given roles. */
export async function venueRecipients(
  venueId: string,
  roles: ('manager' | 'waiter' | 'editor')[] = ['manager'],
): Promise<string[]> {
  const venue = await prisma.venue.findUnique({
    where: { id: venueId },
    select: {
      business: { select: { ownerId: true } },
      staff: { where: { role: { in: roles } }, select: { userId: true } },
    },
  });
  if (!venue) return [];
  return [...new Set([venue.business.ownerId, ...venue.staff.map((s) => s.userId)])];
}
