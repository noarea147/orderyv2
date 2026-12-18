/**
 * `PaymentProvider` — the one interface behind every payment of the platform (orders, boosts,
 * subscriptions, physical menus, banners). Two implementations:
 *
 * - `CashProvider`: pay at the counter / on delivery. Nothing to redirect to; the payment stays
 *   `pending` until staff or an admin confirms it (`confirmCashPayment`).
 * - `KonnectProvider`: Tunisian gateway (cards, e-DINAR, wallet). With `PAYMENT_MOCK=true` the
 *   hosted page is simulated locally (`/dev/konnect/<ref>`, no network); otherwise the sandbox /
 *   production API is called with `KONNECT_API_KEY` + `KONNECT_WALLET_ID`.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { PaymentMethod } from '@ordery/db';
import { env } from '../env';
import { ApiError } from '../errors';
import { log } from '../logger';

export interface PaymentInitInput {
  paymentId: string;
  amountMillimes: number;
  /** Shown on the hosted page / bank statement. */
  description: string;
  /** Absolute URLs (or app deep links) the payer comes back to. */
  successUrl: string;
  failUrl: string;
  /** Absolute URL the provider calls server-to-server. */
  webhookUrl: string;
  /** Origin of the web app for locally hosted pages (mock). */
  origin: string;
  payer?: { name?: string | null; email?: string | null; phone?: string | null };
}

export interface PaymentInitResult {
  /** `pending`: waiting for the payer / the counter. Providers never return `paid` at init. */
  status: 'pending';
  providerRef: string | null;
  /** Hosted payment page to redirect to; null when there is nothing to open (cash). */
  paymentUrl: string | null;
  raw?: unknown;
}

export interface PaymentVerification {
  status: 'paid' | 'failed' | 'pending';
  /** Amount the provider says was paid, when it reports one. */
  amountMillimes?: number;
  raw?: unknown;
}

export interface PaymentRefundResult {
  /**
   * `refunded`: the provider returned the money. `manual`: the provider has no refund API (cash,
   * Konnect) — the money is returned by hand (counter / Konnect back-office); we only record it.
   */
  status: 'refunded' | 'manual';
  raw?: unknown;
}

export interface PaymentProvider {
  readonly code: PaymentMethod;
  init(input: PaymentInitInput): Promise<PaymentInitResult>;
  /** Asks the provider for the authoritative state of a payment. */
  verify(providerRef: string): Promise<PaymentVerification>;
  /** Refunds a paid payment (optional: providers without it are treated as `manual`). */
  refund?(input: { providerRef: string | null; amountMillimes: number; reason?: string | null }): Promise<PaymentRefundResult>;
}

export class CashProvider implements PaymentProvider {
  readonly code = 'cash' as const;
  async init(): Promise<PaymentInitResult> {
    return { status: 'pending', providerRef: null, paymentUrl: null };
  }
  async verify(): Promise<PaymentVerification> {
    // Only a human can confirm cash: see `confirmCashPayment()`.
    return { status: 'pending' };
  }
  async refund(): Promise<PaymentRefundResult> {
    // Cash goes back at the counter / with the courier.
    return { status: 'manual' };
  }
}

// ── Konnect ──────────────────────────────────────────────────────────────────
export const MOCK_REF_PREFIX = 'mock_';

/** HMAC that authenticates the mock hosted page → webhook call. */
export function signMockWebhook(paymentRef: string, status: 'paid' | 'failed'): string {
  return createHmac('sha256', env.konnect.webhookSecret).update(`${paymentRef}:${status}`).digest('hex');
}

export function verifyMockSignature(paymentRef: string, status: 'paid' | 'failed', signature: string): boolean {
  const expected = Buffer.from(signMockWebhook(paymentRef, status), 'utf8');
  const given = Buffer.from(signature, 'utf8');
  return expected.length === given.length && timingSafeEqual(expected, given);
}

interface KonnectInitResponse {
  payUrl?: string;
  paymentRef?: string;
}

interface KonnectPaymentResponse {
  payment?: { status?: string; amount?: number; reachedAmount?: number; transactions?: { status?: string }[] };
}

export class KonnectProvider implements PaymentProvider {
  readonly code = 'konnect' as const;

  constructor(
    private readonly options: {
      mock?: boolean;
      apiUrl?: string;
      apiKey?: string;
      walletId?: string;
      fetchImpl?: typeof fetch;
    } = {},
  ) {}

  get isMock(): boolean {
    return this.options.mock ?? env.paymentMock;
  }

  private get api() {
    return {
      url: this.options.apiUrl ?? env.konnect.apiUrl,
      key: this.options.apiKey ?? env.konnect.apiKey,
      wallet: this.options.walletId ?? env.konnect.walletId,
      fetch: this.options.fetchImpl ?? fetch,
    };
  }

  async init(input: PaymentInitInput): Promise<PaymentInitResult> {
    if (this.isMock) {
      // Deterministic local flow: the "hosted page" is ours and calls our own webhook.
      const providerRef = `${MOCK_REF_PREFIX}${randomBytes(12).toString('hex')}`;
      return {
        status: 'pending',
        providerRef,
        paymentUrl: `${input.origin}/dev/konnect/${providerRef}`,
        raw: { mock: true },
      };
    }

    const api = this.api;
    if (!api.key || !api.wallet) {
      throw new ApiError('PAYMENT_FAILED', 'Online payment is not configured', {
        status: 503,
        details: { reason: 'konnect_not_configured' },
      });
    }
    const [firstName, ...rest] = (input.payer?.name ?? '').trim().split(/\s+/).filter(Boolean);
    let res: Response;
    try {
      res = await api.fetch(`${api.url}/payments/init-payment`, {
        method: 'POST',
        headers: { 'x-api-key': api.key, 'content-type': 'application/json' },
        body: JSON.stringify({
          receiverWalletId: api.wallet,
          token: 'TND',
          // Konnect amounts are in millimes for TND — same unit as ours, no conversion.
          amount: input.amountMillimes,
          type: 'immediate',
          description: input.description.slice(0, 280),
          acceptedPaymentMethods: ['wallet', 'bank_card', 'e-DINAR'],
          lifespan: 30,
          checkoutForm: true,
          addPaymentFeesToAmount: false,
          firstName: firstName ?? undefined,
          lastName: rest.join(' ') || undefined,
          phoneNumber: input.payer?.phone?.replace(/^\+216/, '') ?? undefined,
          email: input.payer?.email ?? undefined,
          orderId: input.paymentId,
          webhook: input.webhookUrl,
          silentWebhook: true,
          successUrl: input.successUrl,
          failUrl: input.failUrl,
          theme: 'light',
        }),
      });
    } catch (error) {
      throw new ApiError('PAYMENT_FAILED', 'The payment gateway is unreachable', { status: 502, cause: error });
    }
    const data = (await res.json().catch(() => ({}))) as KonnectInitResponse;
    if (!res.ok || !data.payUrl || !data.paymentRef) {
      log().error({ status: res.status, data }, 'konnect init-payment failed');
      throw new ApiError('PAYMENT_FAILED', 'The payment gateway refused the request', { status: 502 });
    }
    return { status: 'pending', providerRef: data.paymentRef, paymentUrl: data.payUrl, raw: data };
  }

  async verify(providerRef: string): Promise<PaymentVerification> {
    if (this.isMock || providerRef.startsWith(MOCK_REF_PREFIX)) {
      // Mock payments are only settled by the signed webhook call of the mock page.
      return { status: 'pending' };
    }
    const api = this.api;
    let res: Response;
    try {
      res = await api.fetch(`${api.url}/payments/${encodeURIComponent(providerRef)}`, {
        headers: { 'x-api-key': api.key },
      });
    } catch (error) {
      throw new ApiError('PAYMENT_FAILED', 'The payment gateway is unreachable', { status: 502, cause: error });
    }
    if (res.status === 404) return { status: 'failed', raw: { notFound: true } };
    const data = (await res.json().catch(() => ({}))) as KonnectPaymentResponse;
    if (!res.ok) {
      log().error({ status: res.status, data }, 'konnect get-payment failed');
      throw new ApiError('PAYMENT_FAILED', 'The payment gateway did not answer', { status: 502 });
    }
    const status = data.payment?.status;
    if (status === 'completed') {
      return { status: 'paid', amountMillimes: data.payment?.reachedAmount ?? data.payment?.amount, raw: data };
    }
    const anyFailed = data.payment?.transactions?.some((t) => t.status === 'failed_payment') ?? false;
    const anyPending = data.payment?.transactions?.some((t) => t.status === 'pending_payment') ?? false;
    if (status === 'expired' || status === 'failed' || (anyFailed && !anyPending && status !== 'pending')) {
      return { status: 'failed', raw: data };
    }
    return { status: 'pending', raw: data };
  }

  async refund(input: { providerRef: string | null; amountMillimes: number }): Promise<PaymentRefundResult> {
    if (this.isMock || input.providerRef?.startsWith(MOCK_REF_PREFIX)) {
      return { status: 'refunded', raw: { mock: true, providerRef: input.providerRef, amountMillimes: input.amountMillimes } };
    }
    // Konnect exposes no refund endpoint: the refund is issued from the Konnect back-office.
    return { status: 'manual', raw: { providerRef: input.providerRef } };
  }
}

const globalForProviders = globalThis as typeof globalThis & {
  __orderyPaymentProviders?: Partial<Record<PaymentMethod, PaymentProvider>>;
};

/** Provider for a payment method (override one with `setPaymentProvider` in tests). */
export function getPaymentProvider(method: PaymentMethod): PaymentProvider {
  const overrides = globalForProviders.__orderyPaymentProviders;
  const override = overrides?.[method];
  if (override) return override;
  return method === 'cash' ? new CashProvider() : new KonnectProvider();
}

export function setPaymentProvider(method: PaymentMethod, provider: PaymentProvider | null): void {
  const overrides = (globalForProviders.__orderyPaymentProviders ??= {});
  if (provider) overrides[method] = provider;
  else delete overrides[method];
}
