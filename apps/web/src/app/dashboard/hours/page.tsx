import { toLocalDate } from '@ordery/shared';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Forbidden } from '@/components/dashboard/forbidden';
import { PageHeader } from '@/components/dashboard/page-header';
import { serverNow } from '@/server/clock';
import { dashboardPage } from '@/server/dashboard/page';
import { HoursScreen } from './_components/hours-screen';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.nav');
  return { title: t('hours') };
}

/** Hours & calendar (spec §6.3): weekly grid, special dates, Ramadan hours, month / week calendar. */
export default async function HoursPage() {
  const page = await dashboardPage();
  if (!page.can('hours:write')) return <Forbidden />;
  const t = await getTranslations('dashboard');
  const today = toLocalDate(await serverNow());
  return (
    <div className="space-y-6">
      <PageHeader title={t('nav.hours')} description={t('hoursUi.subtitle')} />
      <HoursScreen venueId={page.venueId} today={today} />
    </div>
  );
}
