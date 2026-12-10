/** Fulfilment of subscription payments (registered through `src/server/payments/hooks.ts`). */
import { now as clockNow } from '../clock';
import { onPaymentSucceeded } from '../payments/registry';
import { fulfilSubscriptionPayment } from './service';

onPaymentSucceeded(
  'subscription',
  async (payment) => {
    await fulfilSubscriptionPayment(payment, clockNow());
  },
  'billing',
);
