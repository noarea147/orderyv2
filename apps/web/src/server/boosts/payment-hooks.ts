/** Fulfilment of boost and banner payments (registered through `src/server/payments/hooks.ts`). */
import { onPaymentFailed, onPaymentSucceeded } from '../payments/registry';
import { now as clockNow } from '../clock';
import { activatePaidBanner } from './banners';
import { activatePaidBoost, releaseUnpaidBoost } from './service';

onPaymentSucceeded(
  'boost',
  async (payment) => {
    await activatePaidBoost(payment.refId, payment.paidAt ?? clockNow());
  },
  'boosts',
);

onPaymentFailed(
  'boost',
  async (payment) => {
    // A declined card keeps the booking so the owner can retry (`POST /biz/boosts/:id/pay`);
    // an explicit cancellation releases the slot.
    if (payment.status === 'cancelled') await releaseUnpaidBoost(payment.refId);
  },
  'boosts',
);

onPaymentSucceeded(
  'banner',
  async (payment) => {
    await activatePaidBanner(payment.refId);
  },
  'banners',
);
