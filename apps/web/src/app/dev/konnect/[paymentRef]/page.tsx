import { prisma } from '@ordery/db';
import { formatTND } from '@ordery/shared';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from '@ordery/ui';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { env } from '@/server/env';
import { requestOrigin } from '@/server/http';
import { logger } from '@/server/logger';
import { buildReturnUrl, safeReturnUrl, signMockWebhook } from '@/server/payments';

/**
 * Mock of Konnect's hosted payment page (`PAYMENT_MOCK=true`). "Pay" / "Fail" call the real
 * webhook endpoint over HTTP with an HMAC signature — the same code path a Konnect notification
 * takes — and then send the payer back to the `returnUrl` given at init.
 */
async function settleAction(formData: FormData): Promise<void> {
  'use server';
  if (!env.devToolsEnabled || !env.paymentMock) notFound();
  const paymentRef = String(formData.get('paymentRef') ?? '');
  const outcome = formData.get('outcome') === 'paid' ? 'paid' : 'failed';
  const payment = await prisma.payment.findUnique({ where: { providerRef: paymentRef } });
  if (!payment) notFound();

  const origin = requestOrigin(await headers());
  const url = new URL(`${origin}/api/v1/payments/konnect/webhook`);
  url.searchParams.set('payment_ref', paymentRef);
  url.searchParams.set('status', outcome);
  url.searchParams.set('sig', signMockWebhook(paymentRef, outcome));
  const response = await fetch(url, { method: 'POST', cache: 'no-store' });
  if (!response.ok) {
    logger.error({ status: response.status, body: await response.text() }, 'mock konnect webhook call failed');
    throw new Error(`Webhook responded ${response.status}`);
  }

  const meta = (payment.meta ?? {}) as { returnUrl?: string };
  redirect(buildReturnUrl(safeReturnUrl(meta.returnUrl), origin, payment.id, outcome === 'paid' ? 'success' : 'failed'));
}

export default async function MockKonnectPage({ params }: { params: Promise<{ paymentRef: string }> }) {
  if (!env.paymentMock) notFound();
  const { paymentRef } = await params;
  const payment = await prisma.payment.findUnique({ where: { providerRef: paymentRef } });
  if (!payment || payment.provider !== 'konnect') notFound();
  const pending = payment.status === 'pending';

  return (
    <div className="mx-auto max-w-md" dir="ltr">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle>Konnect (mock)</CardTitle>
            <Badge variant={pending ? 'warning' : payment.status === 'paid' ? 'success' : 'destructive'} data-testid="payment-status">
              {payment.status}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            Simulated hosted payment page. No money moves; nothing leaves this machine.
          </p>
        </CardHeader>
        <CardContent className="space-y-5">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-muted-foreground">Amount</dt>
            <dd className="ltr-nums text-end text-xl font-extrabold" data-testid="payment-amount">
              {formatTND(payment.amountMillimes, 'fr')}
            </dd>
            <dt className="text-muted-foreground">Purpose</dt>
            <dd className="text-end">{payment.purpose}</dd>
            <dt className="text-muted-foreground">Reference</dt>
            <dd className="truncate text-end font-mono text-xs">{paymentRef}</dd>
          </dl>

          {pending ? (
            <form action={settleAction} className="grid gap-2">
              <input type="hidden" name="paymentRef" value={paymentRef} />
              <Button type="submit" name="outcome" value="paid" size="lg" data-testid="mock-pay">
                Pay {formatTND(payment.amountMillimes, 'fr')}
              </Button>
              <Button type="submit" name="outcome" value="failed" variant="outline" data-testid="mock-fail">
                Simulate a failed payment
              </Button>
            </form>
          ) : (
            <p className="rounded-lg bg-muted px-3 py-2 text-sm">This payment is already {payment.status}.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
