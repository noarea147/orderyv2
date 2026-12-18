import { formatTND } from '@ordery/shared';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { listRefundsDue } from '@/server/admin/refunds';
import { requireRole } from '@/server/auth/session';
import { RefundButton } from './refund-button';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('admin');
  return { title: t('nav.payments') };
}

/** Money received for a purchase that was already closed (e.g. paid after the order was cancelled). */
export default async function AdminPaymentsPage() {
  await requireRole('admin', '/admin/payments');
  const [t, locale, rows] = await Promise.all([getTranslations('admin'), getLocale(), listRefundsDue()]);
  const dateFormat = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-TN' : `${locale}-TN`, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Tunis',
  });
  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">{t('nav.payments')}</h1>
        <p className="page-subtitle">{t('payments.subtitle')}</p>
      </div>
      {rows.length === 0 ? (
        <p className="rounded-xl border bg-card px-4 py-6 text-sm text-muted-foreground">{t('payments.empty')}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm" data-testid="refunds-due">
            <thead className="text-start text-xs text-muted-foreground">
              <tr className="border-b">
                <th scope="col" className="px-4 py-2 text-start font-semibold">{t('payments.paidAt')}</th>
                <th scope="col" className="px-4 py-2 text-start font-semibold">{t('dashboard.purpose')}</th>
                <th scope="col" className="px-4 py-2 text-start font-semibold">{t('payments.reference')}</th>
                <th scope="col" className="px-4 py-2 text-end font-semibold">{t('payments.amount')}</th>
                <th scope="col" className="px-4 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="px-4 py-3">{row.paidAt ? dateFormat.format(new Date(row.paidAt)) : '—'}</td>
                  <td className="px-4 py-3">{t(`purposes.${row.purpose}`)}</td>
                  <td className="px-4 py-3">
                    <p>{row.label ?? row.refId}</p>
                    <p className="ltr-nums text-xs text-muted-foreground">{row.providerRef ?? row.id}</p>
                  </td>
                  <td className="ltr-nums px-4 py-3 text-end font-semibold">{formatTND(row.amountMillimes, locale)}</td>
                  <td className="px-4 py-3 text-end">
                    <RefundButton paymentId={row.id} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
