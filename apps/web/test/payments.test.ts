import { prisma } from '@ordery/db';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { POST as initRoute } from '@/app/api/v1/payments/[id]/init/route';
import { GET as getRoute } from '@/app/api/v1/payments/[id]/route';
import { POST as webhookRoute } from '@/app/api/v1/payments/konnect/webhook/route';
import {
  clearPaymentHooks,
  confirmCashPayment,
  createPayment,
  onPaymentFailed,
  onPaymentSucceeded,
  signMockWebhook,
} from '@/server/payments';
import { call, ORIGIN, type ErrorBody } from './helpers';

interface PaymentBody {
  id: string;
  status: string;
  paymentUrl: string | null;
  amountMillimes: number;
}

let counter = 0;
async function newBoostPayment(provider: 'konnect' | 'cash' = 'konnect') {
  counter += 1;
  return createPayment({
    purpose: 'boost',
    refId: `test_boost_${Date.now()}_${counter}`,
    amountMillimes: 45_000,
    provider,
    businessId: 'seed_business_1',
  });
}

function webhook(paymentRef: string, status: string, sig: string) {
  const query = new URLSearchParams({ payment_ref: paymentRef, status, sig });
  return call<PaymentBody | ErrorBody>(webhookRoute, `/api/v1/payments/konnect/webhook?${query}`, { method: 'POST' });
}

describe('Konnect mock flow', () => {
  const succeeded: string[] = [];
  const failed: string[] = [];

  beforeEach(() => {
    succeeded.length = 0;
    failed.length = 0;
    clearPaymentHooks();
    onPaymentSucceeded('boost', (payment) => void succeeded.push(payment.id), 'test');
    onPaymentFailed('boost', (payment) => void failed.push(payment.id), 'test');
  });
  afterEach(() => clearPaymentHooks());

  it('init → mock page URL → signed webhook → paid, hook runs exactly once', async () => {
    const payment = await newBoostPayment();
    expect(payment.status).toBe('pending');
    expect(Number.isInteger(payment.amountMillimes)).toBe(true);

    const init = await call<PaymentBody>(initRoute, `/api/v1/payments/${payment.id}/init`, {
      method: 'POST',
      as: 'owner1',
      body: { returnUrl: '/dashboard/boosts' },
      params: { id: payment.id },
    });
    expect(init.status).toBe(200);
    expect(init.body.status).toBe('pending');
    expect(init.body.paymentUrl).toMatch(new RegExp(`^${ORIGIN}/dev/konnect/mock_[0-9a-f]+$`));
    const paymentRef = init.body.paymentUrl!.split('/').pop()!;

    // A forged call is refused and changes nothing.
    const forged = await webhook(paymentRef, 'paid', 'deadbeef');
    expect(forged.status).toBe(403);
    // A signature for "failed" cannot be replayed as "paid".
    expect((await webhook(paymentRef, 'paid', signMockWebhook(paymentRef, 'failed'))).status).toBe(403);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe('pending');
    expect(succeeded).toEqual([]);

    const paid = await webhook(paymentRef, 'paid', signMockWebhook(paymentRef, 'paid'));
    expect(paid.status).toBe(200);
    expect(succeeded).toEqual([payment.id]);

    // Webhooks are retried by providers: the second delivery is a no-op.
    const again = await webhook(paymentRef, 'paid', signMockWebhook(paymentRef, 'paid'));
    expect(again.status).toBe(200);
    expect(succeeded).toEqual([payment.id]);

    const stored = await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
    expect(stored.status).toBe('paid');
    expect(stored.providerRef).toBe(paymentRef);

    const read = await call<PaymentBody>(getRoute, `/api/v1/payments/${payment.id}`, {
      as: 'owner1',
      params: { id: payment.id },
    });
    expect(read.body).toMatchObject({ id: payment.id, status: 'paid', amountMillimes: 45_000, paymentUrl: null });
  });

  it('a failed payment runs the failure hook and cannot be paid afterwards', async () => {
    const payment = await newBoostPayment();
    const init = await call<PaymentBody>(initRoute, `/api/v1/payments/${payment.id}/init`, {
      method: 'POST',
      as: 'owner1',
      body: {},
      params: { id: payment.id },
    });
    const paymentRef = init.body.paymentUrl!.split('/').pop()!;

    expect((await webhook(paymentRef, 'failed', signMockWebhook(paymentRef, 'failed'))).status).toBe(200);
    expect(failed).toEqual([payment.id]);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe('failed');

    await webhook(paymentRef, 'paid', signMockWebhook(paymentRef, 'paid'));
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe('failed');
    expect(succeeded).toEqual([]);

    const retry = await call<ErrorBody>(initRoute, `/api/v1/payments/${payment.id}/init`, {
      method: 'POST',
      as: 'owner1',
      body: {},
      params: { id: payment.id },
    });
    expect(retry.status).toBe(409);
  });

  it('only the payer, the business owner or an admin can start or read a payment', async () => {
    const payment = await newBoostPayment();
    const options = { method: 'POST', body: {}, params: { id: payment.id } } as const;
    expect((await call(initRoute, `/api/v1/payments/${payment.id}/init`, options)).status).toBe(404);
    for (const user of ['customer', 'owner2', 'waiter'] as const) {
      const result = await call(initRoute, `/api/v1/payments/${payment.id}/init`, { ...options, as: user });
      expect(result.status, user).toBe(404);
    }
    expect((await call(getRoute, `/api/v1/payments/${payment.id}`, { as: 'owner2', params: { id: payment.id } })).status).toBe(404);
    expect((await call(getRoute, `/api/v1/payments/${payment.id}`, { as: 'admin', params: { id: payment.id } })).status).toBe(200);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).providerRef).toBeNull();
  });

  it('paying again gives the open hosted page back instead of orphaning it', async () => {
    const payment = await newBoostPayment();
    const init = async (returnUrl: string, at: string) =>
      (
        await call<PaymentBody>(initRoute, `/api/v1/payments/${payment.id}/init`, {
          method: 'POST',
          as: 'owner1',
          body: { returnUrl },
          params: { id: payment.id },
          headers: { 'x-ordery-now': at },
        })
      ).body.paymentUrl;
    const first = await init('/dashboard/boosts', '2026-11-18T10:00:00.000Z');
    expect(first).toContain('/dev/konnect/');
    expect(await init('/dashboard/boosts', '2026-11-18T10:15:00.000Z')).toBe(first);

    // Another return page, an expired page or another amount need a new one.
    const elsewhere = await init('/dashboard', '2026-11-18T10:16:00.000Z');
    expect(elsewhere).not.toBe(first);
    const later = await init('/dashboard', '2026-11-18T10:40:00.000Z');
    expect(later).not.toBe(elsewhere);
    await prisma.payment.update({ where: { id: payment.id }, data: { amountMillimes: 30_000 } });
    expect(await init('/dashboard', '2026-11-18T10:41:00.000Z')).not.toBe(later);
  });

  it('unknown payment references are a 404', async () => {
    expect((await webhook('mock_unknown', 'paid', signMockWebhook('mock_unknown', 'paid'))).status).toBe(404);
  });

  it('a failing fulfilment hook does not lose the payment', async () => {
    clearPaymentHooks();
    onPaymentSucceeded(
      'boost',
      () => {
        throw new Error('fulfilment exploded');
      },
      'broken',
    );
    const payment = await newBoostPayment();
    const init = await call<PaymentBody>(initRoute, `/api/v1/payments/${payment.id}/init`, {
      method: 'POST',
      as: 'owner1',
      body: {},
      params: { id: payment.id },
    });
    const paymentRef = init.body.paymentUrl!.split('/').pop()!;
    expect((await webhook(paymentRef, 'paid', signMockWebhook(paymentRef, 'paid'))).status).toBe(200);
    const stored = await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
    expect(stored.status).toBe('paid');
    expect(JSON.stringify(stored.meta)).toContain('fulfilment exploded');
  });
});

describe('cash', () => {
  beforeEach(() => clearPaymentHooks());
  afterEach(() => clearPaymentHooks());

  it('stays pending at init (no payment page) until staff confirm it', async () => {
    const done: string[] = [];
    onPaymentSucceeded('boost', (payment) => void done.push(payment.id), 'test');
    const payment = await newBoostPayment('cash');
    const init = await call<PaymentBody>(initRoute, `/api/v1/payments/${payment.id}/init`, {
      method: 'POST',
      as: 'owner1',
      body: {},
      params: { id: payment.id },
    });
    expect(init.body).toMatchObject({ status: 'pending', paymentUrl: null });
    expect(done).toEqual([]);

    expect((await confirmCashPayment(payment.id)).status).toBe('paid');
    expect(done).toEqual([payment.id]);
    await confirmCashPayment(payment.id);
    expect(done).toEqual([payment.id]);
  });

  it('createPayment refuses non-integer or empty amounts and is idempotent per reference', async () => {
    await expect(
      createPayment({ purpose: 'order', refId: 'x', amountMillimes: 4.5, provider: 'cash' }),
    ).rejects.toThrow();
    await expect(createPayment({ purpose: 'order', refId: 'x', amountMillimes: 0, provider: 'cash' })).rejects.toThrow();

    const refId = `test_idem_${Date.now()}`;
    const input = { purpose: 'boost', refId, amountMillimes: 9_000, provider: 'konnect', businessId: 'seed_business_1' } as const;
    const a = await createPayment(input);
    const b = await createPayment(input);
    expect(b.id).toBe(a.id);
  });
});
