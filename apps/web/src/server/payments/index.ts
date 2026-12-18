/**
 * Payments service: create → init (redirect to the hosted page) → settle (webhook / cash
 * confirmation / reconcile) → fulfilment hooks. Used for orders, boosts, subscriptions, physical
 * menus and banners alike.
 *
 *   const payment = await createPayment({ purpose: 'boost', refId: boost.id, amountMillimes: quote.priceMillimes,
 *                                         provider: 'konnect', userId: user.id, businessId });
 *   // client: POST /api/v1/payments/<payment.id>/init { returnUrl } → { paymentUrl } → redirect
 *   // webhook → settlePayment(…, 'paid') → onPaymentSucceeded('boost') handlers run
 */
import { prisma, type Payment, type PaymentMethod, type PaymentPurpose, type Prisma } from '@ordery/db';
import { APP_NAME, assertMillimes, formatTND, toLocale, translate, type PaymentDto } from '@ordery/shared';
import { sameOriginPath } from '@/lib/safe-path';
import { audit } from '../audit';
import type { AuthContext } from '../auth/context';
import { now as clockNow } from '../clock';
import { env } from '../env';
import { ApiError } from '../errors';
import { log } from '../logger';
import { notify } from '../notifications';
import './hooks';
import { getPaymentProvider, MOCK_REF_PREFIX, verifyMockSignature } from './provider';
import { hooksFor } from './registry';

export { onPaymentFailed, onPaymentSucceeded, clearPaymentHooks, type PaymentHook } from './registry';
export {
  CashProvider,
  KonnectProvider,
  getPaymentProvider,
  setPaymentProvider,
  signMockWebhook,
  verifyMockSignature,
  type PaymentProvider,
  type PaymentInitInput,
  type PaymentInitResult,
  type PaymentVerification,
} from './provider';

type Db = Prisma.TransactionClient | typeof prisma;

export interface CreatePaymentInput {
  purpose: PaymentPurpose;
  /** Id of the Order / Boost / Subscription / PhysicalMenuOrder / Banner being paid. */
  refId: string;
  amountMillimes: number;
  provider: PaymentMethod;
  /** Payer, when signed in. */
  userId?: string | null;
  /** Business billed (boosts, subscriptions, physical menus, banners). */
  businessId?: string | null;
  /** Anything the fulfilment handler needs later (target plan code, period…). */
  meta?: Record<string, unknown>;
  /** Create inside your transaction, together with the thing being paid. */
  db?: Db;
}

/**
 * Creates the `Payment` row (status `pending`). Idempotent per purchase: a still-pending payment
 * for the same purpose + refId + provider + amount is reused instead of duplicated.
 */
export async function createPayment(input: CreatePaymentInput): Promise<Payment> {
  assertMillimes(input.amountMillimes, 'amountMillimes');
  if (input.amountMillimes <= 0) throw new ApiError('BAD_REQUEST', 'Nothing to pay');
  const db = input.db ?? prisma;
  const existing = await db.payment.findFirst({
    where: {
      purpose: input.purpose,
      refId: input.refId,
      provider: input.provider,
      amountMillimes: input.amountMillimes,
      status: 'pending',
    },
    orderBy: { createdAt: 'desc' },
  });
  if (existing) return existing;
  return db.payment.create({
    data: {
      purpose: input.purpose,
      refId: input.refId,
      amountMillimes: input.amountMillimes,
      provider: input.provider,
      userId: input.userId ?? null,
      businessId: input.businessId ?? null,
      meta: (input.meta ?? undefined) as Prisma.InputJsonValue | undefined,
    },
  });
}

/**
 * Closes the other open payments of a purchase so it can only be paid once (method switch, or paid
 * through another payment). The provider is asked first: money that already arrived is settled as
 * paid, not cancelled. Returns that payment when there is one.
 */
export async function closeOpenPayments(
  ref: { purpose: PaymentPurpose; refId: string; exceptId?: string },
  reason: string,
): Promise<Payment | null> {
  const open = await prisma.payment.findMany({
    where: {
      purpose: ref.purpose,
      refId: ref.refId,
      status: 'pending',
      ...(ref.exceptId ? { id: { not: ref.exceptId } } : {}),
    },
    select: { id: true },
  });
  let paid: Payment | null = null;
  for (const { id } of open) {
    const checked = await reconcilePayment(id);
    const final = checked.status === 'pending' ? (await settlePayment(id, 'cancelled', { reason })).payment : checked;
    if (final.status === 'paid') paid = final;
  }
  return paid;
}

export function toPaymentDto(payment: Payment): PaymentDto {
  return {
    id: payment.id,
    provider: payment.provider,
    purpose: payment.purpose,
    refId: payment.refId,
    amountMillimes: payment.amountMillimes,
    status: payment.status,
    paymentUrl: payment.status === 'pending' ? payment.paymentUrl : null,
    createdAt: payment.createdAt.toISOString(),
  };
}

function metaOf(payment: Payment): Record<string, unknown> {
  return typeof payment.meta === 'object' && payment.meta !== null && !Array.isArray(payment.meta)
    ? (payment.meta as Record<string, unknown>)
    : {};
}

/**
 * Where the payer may be sent back: a same-origin path (`/dashboard/boosts/…`) or an app deep
 * link (`ordery://…`, `exp://…` in dev). Anything else (open redirect) falls back to `/`.
 */
export function safeReturnUrl(returnUrl: string | undefined | null): string {
  if (!returnUrl) return '/';
  const value = returnUrl.trim();
  const path = sameOriginPath(value);
  if (path) return path;
  if (/^ordery:\/\//i.test(value)) return value;
  if (!env.isProduction && /^exp(\+[\w-]+)?:\/\//i.test(value)) return value;
  return '/';
}

/** `returnUrl` + `payment=<result>&paymentId=<id>`, absolute for web paths. */
export function buildReturnUrl(returnUrl: string, origin: string, paymentId: string, result: 'success' | 'failed'): string {
  const absolute = returnUrl.startsWith('/') ? `${origin}${returnUrl}` : returnUrl;
  const separator = absolute.includes('?') ? '&' : '?';
  return `${absolute}${separator}payment=${result}&paymentId=${encodeURIComponent(paymentId)}`;
}

/**
 * May this caller see / pay this payment? The payer, the owner of the billed business, an admin —
 * or, for guest orders, whoever holds the order's `accessToken`.
 */
export async function assertPaymentAccess(
  auth: AuthContext,
  payment: Payment,
  accessToken?: string | null,
): Promise<void> {
  if (auth.isAdmin) return;
  if (auth.user && payment.userId === auth.user.id) return;
  if (payment.businessId && auth.memberships.businesses.some((b) => b.id === payment.businessId)) return;
  if (payment.purpose === 'order' && accessToken) {
    const order = await prisma.order.findUnique({ where: { id: payment.refId }, select: { accessToken: true } });
    if (order && order.accessToken === accessToken) return;
  }
  // Same answer as a missing payment: ids must not be probeable.
  throw new ApiError('NOT_FOUND', 'Payment not found');
}

export interface InitPaymentOptions {
  /** Origin the request came in on (`https://ordery.app`); hosted mock pages and webhooks use it. */
  origin: string;
  returnUrl?: string | null;
  payer?: { name?: string | null; email?: string | null; phone?: string | null };
}

/** A hosted page already opened for this payment is offered again for this long (Konnect's lives 30 min). */
const HOSTED_PAGE_REUSE_MS = 20 * 60_000;

/**
 * Is the stored hosted page still right for this request? Asking the provider again would replace
 * `providerRef`, and money paid on the first page could no longer be matched to the payment.
 */
function canReuseHostedPage(payment: Payment, returnUrl: string, origin: string, at: Date): boolean {
  if (!payment.providerRef || !payment.paymentUrl) return false;
  const meta = metaOf(payment);
  if (meta.returnUrl !== returnUrl || meta.origin !== origin) return false;
  // The total changes when staff mark an item of a still unpaid order unavailable.
  if (meta.initAmountMillimes !== payment.amountMillimes || typeof meta.initAt !== 'string') return false;
  const age = at.getTime() - Date.parse(meta.initAt);
  return age >= 0 && age < HOSTED_PAGE_REUSE_MS;
}

/**
 * Starts (or resumes) the payment with its provider and stores `providerRef` / `paymentUrl`.
 * Calling it again soon with the same return page gives the same hosted page back.
 * Konnect → `paymentUrl` to redirect to. Cash → no URL: the payment stays pending until confirmed.
 */
export async function initPayment(paymentId: string, options: InitPaymentOptions): Promise<Payment> {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment) throw new ApiError('NOT_FOUND', 'Payment not found');
  if (payment.status === 'paid') return payment;
  if (payment.status !== 'pending') {
    throw new ApiError('CONFLICT', 'This payment can no longer be paid', { details: { status: payment.status } });
  }

  const returnUrl = safeReturnUrl(options.returnUrl);
  const at = clockNow();
  if (canReuseHostedPage(payment, returnUrl, options.origin, at)) return payment;
  const provider = getPaymentProvider(payment.provider);
  const result = await provider.init({
    paymentId: payment.id,
    amountMillimes: payment.amountMillimes,
    description: `${APP_NAME} · ${payment.purpose.replace('_', ' ')} · ${payment.id}`,
    successUrl: buildReturnUrl(returnUrl, options.origin, payment.id, 'success'),
    failUrl: buildReturnUrl(returnUrl, options.origin, payment.id, 'failed'),
    webhookUrl: `${options.origin}/api/v1/payments/konnect/webhook`,
    origin: options.origin,
    payer: options.payer,
  });

  return prisma.payment.update({
    where: { id: payment.id },
    data: {
      providerRef: result.providerRef ?? payment.providerRef,
      paymentUrl: result.paymentUrl,
      meta: {
        ...metaOf(payment),
        returnUrl,
        origin: options.origin,
        initAt: at.toISOString(),
        initAmountMillimes: payment.amountMillimes,
      } as Prisma.InputJsonValue,
      raw: (result.raw ?? undefined) as Prisma.InputJsonValue | undefined,
    },
  });
}

async function runHooks(kind: 'succeeded' | 'failed', payment: Payment): Promise<void> {
  const hooks = hooksFor(kind, payment.purpose);
  if (kind === 'succeeded' && hooks.length === 0) {
    log().warn({ paymentId: payment.id, purpose: payment.purpose }, 'payment paid but no fulfilment handler is registered');
  }
  const errors: string[] = [];
  for (const hook of hooks) {
    try {
      await hook(payment);
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
      log().error({ err: error, paymentId: payment.id, purpose: payment.purpose, kind }, 'payment hook failed');
    }
  }
  if (kind === 'succeeded') {
    // Remember the outcome so an admin (or `retryFulfilment`) can find paid-but-unfulfilled payments.
    await prisma.payment
      .update({
        where: { id: payment.id },
        data: {
          meta: {
            ...metaOf(payment),
            fulfilledAt: errors.length === 0 ? new Date().toISOString() : null,
            fulfilmentErrors: errors.length > 0 ? errors : null,
          } as Prisma.InputJsonValue,
        },
      })
      .catch((error: unknown) => log().error({ err: error }, 'could not record fulfilment state'));
  }
}

/**
 * Moves a pending payment to its final state and runs the fulfilment hooks — exactly once, even
 * when the webhook and the return page race (the status change is a guarded update).
 * Returns the payment and whether THIS call changed it.
 */
export async function settlePayment(
  paymentId: string,
  outcome: 'paid' | 'failed' | 'cancelled',
  raw?: unknown,
): Promise<{ payment: Payment; changed: boolean }> {
  const at = clockNow();
  const updated = await prisma.payment.updateMany({
    where: { id: paymentId, status: 'pending' },
    data: {
      status: outcome,
      paidAt: outcome === 'paid' ? at : null,
      ...(raw === undefined ? {} : { raw: JSON.parse(JSON.stringify(raw)) as Prisma.InputJsonValue }),
    },
  });
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment) throw new ApiError('NOT_FOUND', 'Payment not found');
  if (updated.count === 0) {
    if (outcome === 'paid' && payment.status === 'cancelled') {
      // The payer finished a hosted page we had already closed: the money must be given back.
      return { payment: await recordLatePayment(payment, raw, at), changed: false };
    }
    return { payment, changed: false };
  }

  log().info({ paymentId, purpose: payment.purpose, outcome, amountMillimes: payment.amountMillimes }, 'payment settled');
  await runHooks(outcome === 'paid' ? 'succeeded' : 'failed', payment);
  const fresh = await prisma.payment.findUnique({ where: { id: paymentId } });
  return { payment: fresh ?? payment, changed: true };
}

/** `Payment.meta.refundDue.reason` of money that arrived for a purchase we had already closed. */
export const REFUND_DUE_PAID_AFTER_CANCEL = 'paid_after_cancel';

/** Prisma filter: paid payments whose whole amount is waiting to be given back by an admin. */
export const REFUND_DUE_WHERE = {
  status: 'paid',
  meta: { path: ['refundDue', 'reason'], equals: REFUND_DUE_PAID_AFTER_CANCEL },
} satisfies Prisma.PaymentWhereInput;

/**
 * Money arrived on a payment we had cancelled (order cancelled, method switched, booking expired
 * while the hosted page stayed open). Nothing is fulfilled, but the money is recorded: the payment
 * becomes `paid` with its whole amount owed back (`refundedMillimes`, so revenue stays right) and
 * `meta.refundDue`, which puts it in the admin "payments to refund" list; an audit entry is
 * written and the admins are notified. An order shows the amount as owed back to its customer.
 */
async function recordLatePayment(payment: Payment, raw: unknown, at: Date): Promise<Payment> {
  const flagged = await prisma.payment.updateMany({
    where: { id: payment.id, status: 'cancelled' },
    data: {
      status: 'paid',
      paidAt: at,
      refundedMillimes: payment.amountMillimes,
      meta: {
        ...metaOf(payment),
        refundDue: { reason: REFUND_DUE_PAID_AFTER_CANCEL, at: at.toISOString() },
      } as Prisma.InputJsonValue,
      ...(raw === undefined ? {} : { raw: JSON.parse(JSON.stringify(raw)) as Prisma.InputJsonValue }),
    },
  });
  const fresh = (await prisma.payment.findUnique({ where: { id: payment.id } })) ?? payment;
  if (flagged.count === 0) return fresh;
  log().error(
    { paymentId: payment.id, purpose: payment.purpose, refId: payment.refId, amountMillimes: payment.amountMillimes },
    'cancelled payment was paid: refund it',
  );
  try {
    if (payment.purpose === 'order') {
      await prisma.order.updateMany({
        where: { id: payment.refId, paymentStatus: { notIn: ['paid', 'refunded'] } },
        data: { paymentStatus: 'paid', refundDueMillimes: payment.amountMillimes },
      });
    }
    await audit({ id: null, label: 'system' }, 'payment.refund_due', 'payment', payment.id, {
      purpose: payment.purpose,
      refId: payment.refId,
      amountMillimes: payment.amountMillimes,
      reason: REFUND_DUE_PAID_AFTER_CANCEL,
    });
    const admins = await prisma.user.findMany({ where: { role: 'admin' }, select: { id: true, locale: true } });
    for (const admin of admins) {
      const locale = toLocale(admin.locale);
      const params = { amount: formatTND(payment.amountMillimes, locale) };
      await notify(admin.id, 'system', {
        titleKey: 'notifications.refundDue',
        params,
        title: translate(locale, 'notifications.refundDue', params),
        body: translate(locale, 'notifications.refundDueBody'),
        url: '/admin/payments',
      });
    }
  } catch (error) {
    log().error({ err: error, paymentId: payment.id }, 'could not report a payment that must be refunded');
  }
  return fresh;
}

/** Runs the success handlers of an already paid payment again (they are idempotent). */
export async function retryFulfilment(paymentId: string): Promise<Payment> {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment) throw new ApiError('NOT_FOUND', 'Payment not found');
  if (payment.status !== 'paid') throw new ApiError('CONFLICT', 'Only paid payments can be fulfilled');
  await runHooks('succeeded', payment);
  return (await prisma.payment.findUnique({ where: { id: paymentId } })) ?? payment;
}

/** Staff / admin confirm that cash was received (counter, cash on delivery). */
export async function confirmCashPayment(paymentId: string): Promise<Payment> {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment) throw new ApiError('NOT_FOUND', 'Payment not found');
  if (payment.provider !== 'cash') throw new ApiError('BAD_REQUEST', 'Not a cash payment');
  return (await settlePayment(paymentId, 'paid', { confirmed: 'cash' })).payment;
}

/**
 * Bookkeeping refund: marks a paid payment `refunded` (the money itself is returned through the
 * Konnect back-office / at the counter — Konnect exposes no refund API).
 */
export async function markRefunded(paymentId: string): Promise<Payment> {
  const updated = await prisma.payment.updateMany({
    where: { id: paymentId, status: 'paid' },
    data: { status: 'refunded' },
  });
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment) throw new ApiError('NOT_FOUND', 'Payment not found');
  if (updated.count === 0 && payment.status !== 'refunded') {
    throw new ApiError('CONFLICT', 'Only paid payments can be refunded');
  }
  return payment;
}

/**
 * Asks the provider for the truth about a pending payment and settles it when it is final. Used by
 * `GET /payments/:id` so the return page is right even if the webhook is late or lost.
 */
export async function reconcilePayment(paymentId: string): Promise<Payment> {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment) throw new ApiError('NOT_FOUND', 'Payment not found');
  if (payment.status !== 'pending' || !payment.providerRef) return payment;
  try {
    const verification = await getPaymentProvider(payment.provider).verify(payment.providerRef);
    if (verification.status === 'pending') return payment;
    if (
      verification.status === 'paid' &&
      verification.amountMillimes !== undefined &&
      verification.amountMillimes < payment.amountMillimes
    ) {
      log().error({ paymentId, expected: payment.amountMillimes, got: verification.amountMillimes }, 'amount mismatch');
      return (await settlePayment(paymentId, 'failed', verification.raw)).payment;
    }
    return (await settlePayment(paymentId, verification.status, verification.raw)).payment;
  } catch (error) {
    log().warn({ err: error, paymentId }, 'payment reconcile failed');
    return payment;
  }
}

export interface KonnectWebhookInput {
  paymentRef: string;
  /** Mock flow only: the outcome chosen on the mock page… */
  mockStatus?: string | null;
  /** …and its HMAC (`signMockWebhook`). */
  signature?: string | null;
}

/**
 * Handles `GET|POST /api/v1/payments/konnect/webhook?payment_ref=…`.
 *
 * Trust model: the query string is never believed.
 * - Real Konnect: the reference must belong to one of our payments, then the state is fetched from
 *   the Konnect API with our key (server-to-server verification) and the amount is compared.
 * - Mock (`mock_*` references, only when `PAYMENT_MOCK=true`): the call must carry a valid
 *   HMAC-SHA256 signature made with `KONNECT_WEBHOOK_SECRET`.
 */
export async function handleKonnectWebhook(input: KonnectWebhookInput): Promise<Payment> {
  const payment = await prisma.payment.findUnique({ where: { providerRef: input.paymentRef } });
  if (!payment || payment.provider !== 'konnect') throw new ApiError('NOT_FOUND', 'Unknown payment reference');

  if (input.paymentRef.startsWith(MOCK_REF_PREFIX)) {
    if (!env.paymentMock) throw new ApiError('FORBIDDEN', 'Mock payments are disabled');
    const status = input.mockStatus === 'paid' || input.mockStatus === 'failed' ? input.mockStatus : null;
    if (!status || !input.signature || !verifyMockSignature(input.paymentRef, status, input.signature)) {
      throw new ApiError('FORBIDDEN', 'Invalid webhook signature');
    }
    return (await settlePayment(payment.id, status, { mock: true, status })).payment;
  }

  if (payment.status === 'cancelled') {
    // Closed on our side (method switched, booking expired) while the hosted page stayed open.
    const late = await getPaymentProvider('konnect').verify(input.paymentRef);
    return late.status === 'paid' ? (await settlePayment(payment.id, 'paid', late.raw)).payment : payment;
  }
  return reconcilePayment(payment.id);
}
