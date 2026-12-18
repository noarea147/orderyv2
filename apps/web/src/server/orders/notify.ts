/**
 * Customer + staff notifications of the ordering flow. Signed-in customers get an in-app
 * notification (and a push for the moments that matter, "Ready" above all); guests follow the
 * live status page instead. Staff get an in-app "new order" notification.
 */
import { prisma, readTranslations, type OrderStatus } from '@ordery/db';
import { formatTND, orderItemName, toLocale, translate } from '@ordery/shared';
import { notify, notifyMany, venueRecipients } from '../notifications';
import type { OrderRow } from './dto';

const STATUS_KEY: Partial<Record<OrderStatus, string>> = {
  accepted: 'notifications.orderAccepted',
  preparing: 'notifications.orderPreparing',
  ready: 'notifications.orderReady',
  served: 'notifications.orderServed',
  rejected: 'notifications.orderRejected',
  cancelled: 'notifications.orderCancelled',
};

/** Statuses that also send a push (the others are in-app only, to avoid noise). */
const PUSHED: ReadonlySet<OrderStatus> = new Set(['accepted', 'ready', 'rejected', 'cancelled']);

async function localeOf(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { locale: true } });
  return toLocale(user?.locale);
}

export function orderUrl(order: Pick<OrderRow, 'id'>): string {
  return `/orders/${order.id}`;
}

export async function notifyCustomerStatus(order: OrderRow): Promise<void> {
  if (!order.userId) return;
  const key = STATUS_KEY[order.status];
  if (!key) return;
  const locale = await localeOf(order.userId);
  const params = { venue: order.venue.name, number: order.number };
  const title = translate(locale, key, params);
  let body = translate(locale, 'ordering.notify.number', { number: order.number });
  if (order.status === 'ready') {
    body = translate(
      locale,
      order.type === 'pickup' ? 'order.readyPickup' : 'order.readyDineIn',
    );
  }
  if (order.status === 'rejected' && order.rejectReason) {
    body = translate(locale, 'order.rejectedReason', { reason: order.rejectReason });
  }
  await notify(
    order.userId,
    'order_status',
    {
      titleKey: key,
      params,
      title,
      body,
      orderId: order.id,
      venueSlug: order.venue.slug,
      url: orderUrl(order),
    },
    { push: PUSHED.has(order.status) },
  );
}

export async function notifyCustomerItemUnavailable(
  order: OrderRow,
  line: Pick<OrderRow['items'][number], 'nameSnapshot' | 'nameTranslations'>,
): Promise<void> {
  if (!order.userId) return;
  const locale = await localeOf(order.userId);
  const params = {
    item: orderItemName(
      { nameSnapshot: line.nameSnapshot, nameTranslations: readTranslations(line.nameTranslations) },
      locale,
    ),
    venue: order.venue.name,
    total: formatTND(order.totalMillimes, locale),
  };
  await notify(
    order.userId,
    'order_status',
    {
      titleKey: 'ordering.notify.itemUnavailable',
      params,
      title: translate(locale, 'ordering.notify.itemUnavailable', params),
      body: translate(locale, 'ordering.notify.newTotal', params),
      orderId: order.id,
      venueSlug: order.venue.slug,
      url: orderUrl(order),
    },
    { push: true },
  );
}

/** In-app "New order — T12" for the owner, managers and waiters of the venue. */
export async function notifyStaffNewOrder(order: OrderRow): Promise<void> {
  const recipients = await venueRecipients(order.venueId, ['manager', 'waiter']);
  if (recipients.length === 0) return;
  const users = await prisma.user.findMany({
    where: { id: { in: recipients } },
    select: { id: true, locale: true },
  });
  const locales = new Map(users.map((u) => [u.id, toLocale(u.locale)]));
  await notifyMany(recipients, 'order_new', (userId) => {
    const locale = locales.get(userId) ?? 'fr';
    const params = {
      table: order.table ? order.table.label : translate(locale, 'order.type.pickup'),
      number: order.number,
    };
    return {
      titleKey: 'notifications.orderNew',
      params,
      title: translate(locale, 'notifications.orderNew', params),
      body: `${order.number} · ${formatTND(order.totalMillimes, locale)}`,
      orderId: order.id,
      url: '/dashboard/orders',
    };
  });
}
