/**
 * Payment fulfilment for physical menus and refill kits (registered in
 * `src/server/payments/hooks.ts`). Konnect paid → order `paid`; cash confirmed at delivery →
 * payment status `paid`. Failed / cancelled → the order stays `approved` so the owner can retry.
 */
import { prisma } from '@ordery/db';
import { now as clockNow } from '../clock';
import { onPaymentFailed, onPaymentSucceeded } from '../payments/registry';
import { markOrderPaid } from './orders';

onPaymentSucceeded(
  'physical_menu',
  async (payment) => {
    await markOrderPaid(payment.refId, payment.paidAt ?? clockNow(), {
      paymentStatus: 'paid',
      method: payment.provider,
    });
  },
  'physical-menu',
);

onPaymentFailed(
  'physical_menu',
  async (payment) => {
    await prisma.physicalMenuOrder.updateMany({
      where: { id: payment.refId, status: 'approved', paymentMethod: payment.provider, paymentStatus: 'pending' },
      data: { paymentStatus: payment.status === 'cancelled' ? 'cancelled' : 'failed' },
    });
  },
  'physical-menu',
);
