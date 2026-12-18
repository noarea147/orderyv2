/**
 * Payment fulfilment for orders (registered through `src/server/payments/hooks.ts`).
 * - paid: the order is marked paid; a Konnect order appears on the board only now (new-order
 *   alert for the staff).
 * - failed / cancelled: the order's payment status follows; an unpaid Konnect order that the
 *   venue never saw is cancelled.
 * Both are idempotent (webhook retries, return-page reconciliation).
 */
import { prisma } from '@ordery/db';
import { now as clockNow } from '../clock';
import { onPaymentFailed, onPaymentSucceeded } from '../payments/registry';
import { loadOrder, publishOrder, type OrderRow } from './dto';
import { notifyStaffNewOrder } from './notify';

onPaymentSucceeded(
  'order',
  async (payment) => {
    const order = await loadOrder(payment.refId);
    if (!order || order.paymentStatus === 'paid') return;
    await prisma.order.update({
      where: { id: order.id },
      data: { paymentStatus: 'paid', paymentMethod: payment.provider },
    });
    const fresh = (await loadOrder(order.id)) as OrderRow;
    if (payment.provider === 'konnect' && order.status === 'pending') {
      publishOrder(fresh, 'created', payment.id);
      await notifyStaffNewOrder(fresh);
    } else {
      publishOrder(fresh, 'updated', payment.id);
    }
  },
  'orders',
);

onPaymentFailed(
  'order',
  async (payment) => {
    const order = await loadOrder(payment.refId);
    if (!order || order.paymentStatus !== 'pending') return;
    const at = clockNow();
    const outcome = payment.status === 'cancelled' ? 'cancelled' : 'failed';
    const cancelOrder = payment.provider === 'konnect' && order.status === 'pending';
    await prisma.order.update({
      where: { id: order.id },
      data: {
        paymentStatus: outcome,
        ...(cancelOrder ? { status: 'cancelled', closedAt: at } : {}),
      },
    });
    const fresh = (await loadOrder(order.id)) as OrderRow;
    publishOrder(fresh, 'updated', payment.id);
  },
  'orders',
);
