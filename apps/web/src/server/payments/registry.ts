/**
 * Fulfilment hooks: what happens once a payment succeeds (or fails) depends on what was paid for.
 * Each feature registers its handler for its purpose:
 *
 *   // src/server/orders/payment-hooks.ts
 *   onPaymentSucceeded('order', async (payment) => {
 *     await prisma.order.update({ where: { id: payment.refId }, data: { paymentStatus: 'paid' } });
 *   });
 *
 * …and adds ONE import line to `src/server/payments/hooks.ts`, the file that guarantees the
 * handlers are loaded wherever a payment can be settled (webhook, cash confirmation, reconcile).
 *
 * Handlers must be idempotent: they can run again through `retryFulfilment()`.
 */
import type { Payment, PaymentPurpose } from '@ordery/db';

export type PaymentHook = (payment: Payment) => Promise<void> | void;

interface Registry {
  succeeded: Map<PaymentPurpose, Map<string, PaymentHook>>;
  failed: Map<PaymentPurpose, Map<string, PaymentHook>>;
}

const globalForHooks = globalThis as typeof globalThis & { __orderyPaymentHooks?: Registry };
const registry: Registry = (globalForHooks.__orderyPaymentHooks ??= {
  succeeded: new Map(),
  failed: new Map(),
});

function add(
  target: Map<PaymentPurpose, Map<string, PaymentHook>>,
  purpose: PaymentPurpose,
  hook: PaymentHook,
  name: string,
): void {
  let hooks = target.get(purpose);
  if (!hooks) {
    hooks = new Map();
    target.set(purpose, hooks);
  }
  // Keyed by name so hot reloads replace a handler instead of stacking copies of it.
  hooks.set(name, hook);
}

/**
 * Registers what to do when a payment of `purpose` becomes `paid`.
 * @param name unique per handler (default `default`); re-registering a name replaces it.
 */
export function onPaymentSucceeded(purpose: PaymentPurpose, hook: PaymentHook, name = 'default'): void {
  add(registry.succeeded, purpose, hook, name);
}

/** Registers what to do when a payment of `purpose` fails or is cancelled (release a slot…). */
export function onPaymentFailed(purpose: PaymentPurpose, hook: PaymentHook, name = 'default'): void {
  add(registry.failed, purpose, hook, name);
}

export function hooksFor(kind: 'succeeded' | 'failed', purpose: PaymentPurpose): PaymentHook[] {
  return [...(registry[kind].get(purpose)?.values() ?? [])];
}

/** Removes every handler (tests). */
export function clearPaymentHooks(): void {
  registry.succeeded.clear();
  registry.failed.clear();
}
