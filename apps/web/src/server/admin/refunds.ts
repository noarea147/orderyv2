/**
 * Admin refunds: asks the payment's provider to return the money (through the optional
 * `PaymentProvider.refund`), then marks the `Payment` refunded and keeps the provider answer in
 * `meta.refund`. Konnect and cash have no refund API: the result is `manual` and the admin returns
 * the money from the Konnect back-office / at the counter — the bookkeeping is the same.
 */
import { prisma, type Payment, type Prisma } from '@ordery/db';
import type { AuditActor } from '../audit';
import { audit } from '../audit';
import { ApiError } from '../errors';
import { markRefunded, REFUND_DUE_WHERE } from '../payments';
import { getPaymentProvider } from '../payments/provider';

export interface RefundOutcome {
  paymentId: string;
  amountMillimes: number;
  mode: 'refunded' | 'manual';
}

export async function refundPayment(
  paymentId: string,
  options: { actor: AuditActor; reason?: string | null; now: Date },
): Promise<RefundOutcome> {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment) throw new ApiError('NOT_FOUND', 'Payment not found');
  if (payment.status === 'refunded') {
    const prev = readRefundMeta(payment);
    return { paymentId, amountMillimes: payment.amountMillimes, mode: prev?.mode ?? 'manual' };
  }
  if (payment.status !== 'paid') {
    throw new ApiError('CONFLICT', 'Only paid payments can be refunded', { details: { status: payment.status } });
  }
  const provider = getPaymentProvider(payment.provider);
  const result = provider.refund
    ? await provider.refund({ providerRef: payment.providerRef, amountMillimes: payment.amountMillimes, reason: options.reason ?? null })
    : { status: 'manual' as const, raw: undefined };
  await markRefunded(payment.id);
  const meta = (payment.meta && typeof payment.meta === 'object' && !Array.isArray(payment.meta) ? payment.meta : {}) as Record<string, unknown>;
  await prisma.payment.update({
    where: { id: payment.id },
    data: {
      meta: JSON.parse(
        JSON.stringify({
          ...meta,
          refund: { mode: result.status, at: options.now.toISOString(), reason: options.reason ?? null, raw: result.raw ?? null },
        }),
      ) as Prisma.InputJsonValue,
    },
  });
  if (payment.purpose === 'order') {
    // A closed order whose money came in late: its customer has now been given it back.
    await prisma.order.updateMany({
      where: { id: payment.refId, status: { in: ['cancelled', 'rejected'] }, paymentStatus: 'paid' },
      data: { paymentStatus: 'refunded' },
    });
  }
  await audit(options.actor, 'payment.refund', 'payment', payment.id, {
    purpose: payment.purpose,
    refId: payment.refId,
    amountMillimes: payment.amountMillimes,
    mode: result.status,
    reason: options.reason ?? null,
  });
  return { paymentId: payment.id, amountMillimes: payment.amountMillimes, mode: result.status };
}

function readRefundMeta(payment: Payment): { mode: 'refunded' | 'manual' } | null {
  const meta = payment.meta as Record<string, unknown> | null;
  const refund = meta?.refund as { mode?: string } | undefined;
  if (refund?.mode === 'refunded' || refund?.mode === 'manual') return { mode: refund.mode };
  return null;
}

export interface RefundDueRow {
  id: string;
  purpose: Payment['purpose'];
  provider: Payment['provider'];
  amountMillimes: number;
  providerRef: string | null;
  refId: string;
  /** Order number + venue, for order payments. */
  label: string | null;
  paidAt: string | null;
}

/** Money received for a purchase that was already closed: the admin gives it back, then marks it. */
export async function listRefundsDue(limit = 200): Promise<RefundDueRow[]> {
  const payments = await prisma.payment.findMany({
    where: REFUND_DUE_WHERE,
    orderBy: { paidAt: 'desc' },
    take: limit,
  });
  const orders = await prisma.order.findMany({
    where: { id: { in: payments.filter((p) => p.purpose === 'order').map((p) => p.refId) } },
    select: { id: true, number: true, venue: { select: { name: true } } },
  });
  return payments.map((p) => {
    const order = p.purpose === 'order' ? orders.find((o) => o.id === p.refId) : undefined;
    return {
      id: p.id,
      purpose: p.purpose,
      provider: p.provider,
      amountMillimes: p.amountMillimes,
      providerRef: p.providerRef,
      refId: p.refId,
      label: order ? `${order.number} · ${order.venue.name}` : null,
      paidAt: p.paidAt ? p.paidAt.toISOString() : null,
    };
  });
}

export function countRefundsDue(): Promise<number> {
  return prisma.payment.count({ where: REFUND_DUE_WHERE });
}
