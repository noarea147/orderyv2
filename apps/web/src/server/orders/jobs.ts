/**
 * Housekeeping for abandoned online checkouts. A Konnect order whose payer closed the hosted page
 * gets no webhook and would stay `pending` forever: after `maxAgeMinutes` (Konnect's own session
 * lasts 30) its payment is reconciled once more with the provider and, still unpaid, settled
 * `cancelled` — the order payment hook then cancels the order (it never reached the board).
 */
import { prisma } from '@ordery/db';
import { log } from '../logger';
import { reconcilePayment, settlePayment } from '../payments';

export const ABANDONED_CHECKOUT_MINUTES = 60;

export async function cancelAbandonedOnlineOrders(
  at: Date,
  maxAgeMinutes: number = ABANDONED_CHECKOUT_MINUTES,
): Promise<number> {
  const cutoff = new Date(at.getTime() - maxAgeMinutes * 60_000);
  const stale = await prisma.payment.findMany({
    where: { purpose: 'order', provider: 'konnect', status: 'pending', createdAt: { lt: cutoff } },
    select: { id: true },
    take: 1_000,
  });
  let cancelled = 0;
  for (const { id } of stale) {
    try {
      // A webhook may have been lost: ask the provider first, never cancel a paid order.
      const fresh = await reconcilePayment(id);
      if (fresh.status !== 'pending') continue;
      const { changed } = await settlePayment(id, 'cancelled', { reason: 'abandoned_checkout' });
      if (changed) cancelled += 1;
    } catch (error) {
      log().error({ err: error, paymentId: id }, 'could not close abandoned checkout');
    }
  }
  return cancelled;
}
