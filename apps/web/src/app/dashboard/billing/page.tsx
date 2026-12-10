import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Forbidden } from '@/components/dashboard/forbidden';
import { PageHeader } from '@/components/dashboard/page-header';
import { dashboardPage } from '@/server/dashboard/page';
import { BillingScreen } from './_components/billing-screen';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.billing');
  return { title: t('title') };
}

/** Plan & billing (spec §6.10): current plan + usage, plan comparison from the DB, change plan, invoices. */
export default async function BillingPage() {
  const page = await dashboardPage();
  if (!page.can('subscription:read')) return <Forbidden />;
  const t = await getTranslations();
  return (
    <div className="space-y-6">
      <PageHeader title={t('dashboard.billing.title')} description={t('growth.billing.subtitle')} />
      <BillingScreen businessId={page.businessId} canManage={page.can('subscription:manage')} />
    </div>
  );
}
