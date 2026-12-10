import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Forbidden } from '@/components/dashboard/forbidden';
import { PageHeader } from '@/components/dashboard/page-header';
import { getBusinessPlan } from '@/server/plan';
import { dashboardPage } from '@/server/dashboard/page';
import { AnalyticsScreen } from './_components/analytics-screen';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.analytics');
  return { title: t('title') };
}

/** Analytics (spec §6.8): KPIs with deltas, charts, QR scans by table, top items, CSV export (premium). */
export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const page = await dashboardPage();
  if (!page.can('analytics:read')) return <Forbidden />;
  const [t, plan, { days }] = await Promise.all([getTranslations(), getBusinessPlan(page.businessId), searchParams]);
  const requested = days === '30' ? 30 : days === '90' ? 90 : 7;
  return (
    <div className="space-y-6">
      <PageHeader title={t('dashboard.analytics.title')} description={t('growth.analytics.subtitle', { venue: page.venue.name })} />
      <AnalyticsScreen
        venueId={page.venueId}
        initialDays={requested}
        planDays={plan.limits.analyticsDays}
        csvExport={page.feature('csvExport')}
        canUpgrade={page.can('subscription:manage')}
        ordering={page.feature('ordering')}
      />
    </div>
  );
}
