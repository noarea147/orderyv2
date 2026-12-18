/** PDF invoice of a platform payment (plan, boost, banner, physical menu). */
import { prisma } from '@ordery/db';
import { renderInvoicePdf } from '@ordery/pdf';
import { APP_NAME, createTranslator, formatTunisianPhone, type Locale } from '@ordery/shared';
import { hasInvoice, invoiceLabelText } from '@/lib/invoice-label';
import type { AuthContext } from '../auth/context';
import { env } from '../env';
import { ApiError, notFound } from '../errors';
import { requireBusinessAccess } from '../rbac';
import { invoiceLabels, invoiceNumber } from './service';

export async function invoicePdf(
  auth: AuthContext,
  paymentId: string,
  locale: Locale,
): Promise<{ number: string; pdf: Buffer }> {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId }, include: { business: true } });
  // Customer orders are paid to the venue, not to the platform: no invoice from us.
  if (!payment?.business || payment.purpose === 'order') throw notFound('Invoice');
  await requireBusinessAccess(auth, payment.business.id, 'subscription:read');
  if (!hasInvoice(payment.status)) {
    throw new ApiError('CONFLICT', 'This payment has no invoice', { details: { status: payment.status } });
  }

  const t = createTranslator(locale) as (key: string) => string;
  const label = (await invoiceLabels([payment])).get(payment.id) ?? null;
  const number = invoiceNumber(payment);
  const [issuerName = APP_NAME, ...issuerLines] = env.invoiceIssuer;
  const { business } = payment;
  const pdf = await renderInvoicePdf({
    locale,
    number,
    issuer: { name: issuerName, lines: issuerLines.length > 0 ? issuerLines : [env.appUrl.replace(/^https?:\/\//, '')] },
    customer: {
      name: business.legalName,
      lines: [
        ...(business.displayName !== business.legalName ? [business.displayName] : []),
        business.email,
        formatTunisianPhone(business.phone),
      ],
      taxId: business.taxId,
    },
    paidAt: payment.paidAt ?? payment.createdAt,
    paymentMethod: payment.provider,
    items: [
      {
        description: t(`dashboard.billing.purposes.${payment.purpose}`),
        detail: invoiceLabelText(label, t),
        amountMillimes: payment.amountMillimes,
      },
    ],
    refundedMillimes: payment.status === 'refunded' ? payment.amountMillimes : payment.refundedMillimes,
  });
  return { number, pdf };
}
