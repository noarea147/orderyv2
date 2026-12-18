/**
 * Order lifecycle after placement: staff transitions (shared transition map), customer
 * cancellation, per-item "unavailable", cash confirmation. Each change is a guarded update
 * (`where status = <from>`), then broadcast on SSE and notified to the customer.
 */
import { prisma, type OrderStatus, type Prisma } from '@ordery/db';
import { canTransitionOrder, ORDER_CUSTOMER_CANCELLABLE, translate } from '@ordery/shared';
import { audit } from '../audit';
import type { AuthContext } from '../auth/context';
import { ApiError } from '../errors';
import { log } from '../logger';
import { confirmCashPayment, createPayment, markRefunded, settlePayment } from '../payments';
import { requireVenueAccessVia } from '../rbac';
import { revalidateVenueMenu } from './cache';
import { loadOrder, paymentOf, publishOrder, toOrderDto, type OrderRow, type OrderView } from './dto';
import { notifyCustomerItemUnavailable, notifyCustomerStatus } from './notify';
import { totalOfLines } from './pricing';

const venueIdOfOrder = (orderId: string) =>
  prisma.order.findUnique({ where: { id: orderId }, select: { venueId: true } }).then((o) => o?.venueId ?? null);

function timestampsFor(status: OrderStatus, now: Date): Prisma.OrderUpdateManyMutationInput {
  switch (status) {
    case 'accepted':
      return { acceptedAt: now };
    case 'ready':
      return { readyAt: now };
    case 'served':
    case 'cancelled':
    case 'rejected':
      return { closedAt: now };
    default:
      return {};
  }
}

/** Cancelled / rejected orders: release the pending payment, flag a paid one for refund. */
async function closePaymentOf(order: OrderRow): Promise<void> {
  const payment = await paymentOf(order.id);
  if (!payment) return;
  try {
    if (payment.status === 'pending') {
      await settlePayment(payment.id, 'cancelled', { reason: `order_${order.status}` });
    } else if (payment.status === 'paid') {
      await markRefunded(payment.id);
      await prisma.order.update({ where: { id: order.id }, data: { paymentStatus: 'refunded' } });
    }
  } catch (error) {
    log().error({ err: error, orderId: order.id }, 'could not close the payment of a closed order');
  }
}

async function applyTransition(
  order: OrderRow,
  to: OrderStatus,
  now: Date,
  extra: Prisma.OrderUpdateManyMutationInput = {},
): Promise<OrderRow> {
  if (!canTransitionOrder(order.status, to)) {
    throw new ApiError('INVALID_TRANSITION', `Cannot go from ${order.status} to ${to}`, {
      details: { from: order.status, to },
    });
  }
  const updated = await prisma.order.updateMany({
    where: { id: order.id, status: order.status },
    data: { status: to, updatedAt: now, ...timestampsFor(to, now), ...extra },
  });
  if (updated.count === 0) {
    const fresh = await loadOrder(order.id);
    throw new ApiError('CONFLICT', 'The order was changed by someone else', {
      details: { status: fresh?.status ?? null },
    });
  }
  let fresh = (await loadOrder(order.id)) as OrderRow;
  if (to === 'cancelled' || to === 'rejected') {
    await closePaymentOf(fresh);
    fresh = (await loadOrder(order.id)) as OrderRow;
  }
  const payment = await paymentOf(order.id);
  publishOrder(fresh, 'updated', payment?.id ?? null);
  await notifyCustomerStatus(fresh);
  return fresh;
}

/** Staff status change (`PATCH /biz/orders/:id`). */
export async function updateOrderStatus(
  auth: AuthContext,
  orderId: string,
  input: { status: OrderStatus; reason?: string | null },
  now: Date,
): Promise<OrderView> {
  await requireVenueAccessVia(auth, 'order:update_status', () => venueIdOfOrder(orderId));
  const order = await loadOrder(orderId);
  if (!order) throw new ApiError('NOT_FOUND', 'Order not found');
  const reason = input.reason?.trim() || null;
  if (input.status === 'rejected' && !reason) {
    throw new ApiError('VALIDATION_ERROR', 'A reason is required', {
      details: { fieldErrors: { reason: ['reason_required'] } },
    });
  }
  const fresh = await applyTransition(order, input.status, now, {
    ...(input.status === 'rejected' || input.status === 'cancelled' ? { rejectReason: reason } : {}),
  });
  await audit(auth, `order.${input.status}`, 'order', order.id, {
    status: { from: order.status, to: input.status },
    ...(reason ? { reason } : {}),
  });
  const payment = await paymentOf(order.id);
  return toOrderDto(fresh, { staff: true, paymentId: payment?.id ?? null });
}

/** Customer / guest cancellation, only while the venue has not accepted yet. */
export async function cancelOwnOrder(order: OrderRow, now: Date): Promise<OrderView> {
  if (!ORDER_CUSTOMER_CANCELLABLE.includes(order.status)) {
    throw new ApiError('INVALID_TRANSITION', 'The venue already accepted this order', {
      details: { from: order.status, to: 'cancelled' },
    });
  }
  const fresh = await applyTransition(order, 'cancelled', now);
  const payment = await paymentOf(order.id);
  return toOrderDto(fresh, { paymentId: payment?.id ?? null });
}

/**
 * Staff mark one line unavailable: the line is struck out, the total recomputed, the menu item
 * marked sold out (so nobody else orders it), the pending payment amount adjusted and the
 * customer told. When nothing is left the order is rejected.
 */
export async function markOrderItemUnavailable(
  auth: AuthContext,
  orderId: string,
  orderItemId: string,
  now: Date,
  options: { soldOut?: boolean } = {},
): Promise<OrderView> {
  const venue = await requireVenueAccessVia(auth, 'order:update_status', () => venueIdOfOrder(orderId));
  const before = await loadOrder(orderId);
  if (!before) throw new ApiError('NOT_FOUND', 'Order not found');
  if (!before.items.some((i) => i.id === orderItemId)) throw new ApiError('NOT_FOUND', 'Order line not found');

  // One change per order at a time: the row is locked and the lines read again inside the
  // transaction, so two tablets striking different lines both count in the new total.
  const outcome = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;
    const order = (await loadOrder(orderId, tx)) as OrderRow;
    const line = order.items.find((i) => i.id === orderItemId);
    if (!line) throw new ApiError('NOT_FOUND', 'Order line not found');
    if (!['pending', 'accepted', 'preparing'].includes(order.status)) {
      throw new ApiError('INVALID_TRANSITION', 'This order can no longer be changed', {
        details: { from: order.status },
      });
    }
    if (line.unavailable) return { order, line, changed: false as const };

    const remaining = order.items.map((i) => (i.id === line.id ? { ...i, unavailable: true } : i));
    const total = totalOfLines(remaining);
    let refundDueMillimes = order.refundDueMillimes;
    await tx.orderItem.update({ where: { id: line.id }, data: { unavailable: true } });
    // Already paid (online or at the counter): what was paid beyond the new total is owed back.
    // Recorded on the payment (revenue stats subtract it) and on the order (shown to staff + guest).
    const paid = await tx.payment.findFirst({
      where: { purpose: 'order', refId: order.id, status: 'paid' },
      orderBy: { createdAt: 'desc' },
    });
    if (paid) {
      refundDueMillimes = Math.max(paid.refundedMillimes, paid.amountMillimes - total);
      if (refundDueMillimes !== paid.refundedMillimes) {
        await tx.payment.update({ where: { id: paid.id }, data: { refundedMillimes: refundDueMillimes } });
      }
    }
    await tx.order.update({
      where: { id: order.id },
      data: { totalMillimes: total, refundDueMillimes, updatedAt: now },
    });
    if (options.soldOut !== false && line.itemId) {
      await tx.menuItem.updateMany({
        where: { id: line.itemId, section: { menu: { venueId: venue.id } } },
        data: { available: false, soldOutAt: now },
      });
    }
    // Keep a pending payment in step with the new total.
    const payment = await tx.payment.findFirst({
      where: { purpose: 'order', refId: order.id, status: 'pending' },
      orderBy: { createdAt: 'desc' },
    });
    if (payment && total > 0) {
      await tx.payment.update({ where: { id: payment.id }, data: { amountMillimes: total } });
    }
    return { order, line, changed: true as const, remaining, total, refundDueMillimes };
  });
  const { order, line } = outcome;
  if (!outcome.changed) return toOrderDto(order, { staff: true });
  const { remaining, total, refundDueMillimes } = outcome;
  if (options.soldOut !== false && line.itemId) revalidateVenueMenu(venue.id);
  await audit(auth, 'order.item_unavailable', 'order', order.id, {
    orderItemId: line.id,
    item: line.nameSnapshot,
    total: { from: order.totalMillimes, to: total },
    ...(refundDueMillimes !== order.refundDueMillimes
      ? { refundDueMillimes: { from: order.refundDueMillimes, to: refundDueMillimes } }
      : {}),
  });

  let fresh = (await loadOrder(order.id)) as OrderRow;
  if (remaining.every((i) => i.unavailable)) {
    const reason = translate('fr', 'ordering.reasons.itemsUnavailable');
    const to: OrderStatus = canTransitionOrder(fresh.status, 'rejected') ? 'rejected' : 'cancelled';
    fresh = await applyTransition(fresh, to, now, { rejectReason: reason });
  } else {
    const payment = await paymentOf(order.id);
    publishOrder(fresh, 'updated', payment?.id ?? null);
    await notifyCustomerItemUnavailable(fresh, line);
  }
  const payment = await paymentOf(order.id);
  return toOrderDto(fresh, { staff: true, paymentId: payment?.id ?? null });
}

/** "Paid at the counter": confirms the order's cash payment (the payment hook marks the order). */
export async function markOrderPaid(auth: AuthContext, orderId: string): Promise<OrderView> {
  await requireVenueAccessVia(auth, 'order:update_status', () => venueIdOfOrder(orderId));
  const order = await loadOrder(orderId);
  if (!order) throw new ApiError('NOT_FOUND', 'Order not found');
  if (order.paymentMethod !== 'cash') {
    throw new ApiError('BAD_REQUEST', 'Only cash orders are confirmed at the counter');
  }
  if (order.paymentStatus === 'paid') {
    return toOrderDto(order, { staff: true });
  }
  if (order.status === 'cancelled' || order.status === 'rejected') {
    throw new ApiError('INVALID_TRANSITION', 'This order is closed', { details: { from: order.status } });
  }
  let payment = await prisma.payment.findFirst({
    where: { purpose: 'order', refId: order.id, provider: 'cash', status: 'pending' },
    orderBy: { createdAt: 'desc' },
  });
  if (!payment && order.totalMillimes > 0) {
    const venue = await prisma.venue.findUnique({ where: { id: order.venueId }, select: { businessId: true } });
    payment = await createPayment({
      purpose: 'order',
      refId: order.id,
      amountMillimes: order.totalMillimes,
      provider: 'cash',
      userId: order.userId,
      businessId: venue?.businessId ?? null,
    });
  }
  if (payment) await confirmCashPayment(payment.id);
  else await prisma.order.update({ where: { id: order.id }, data: { paymentStatus: 'paid' } });
  await audit(auth, 'order.cash_paid', 'order', order.id, { amountMillimes: order.totalMillimes });
  const fresh = (await loadOrder(order.id)) as OrderRow;
  publishOrder(fresh, 'updated', payment?.id ?? null);
  return toOrderDto(fresh, { staff: true, paymentId: payment?.id ?? null });
}
