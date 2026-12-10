import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Forbidden } from '@/components/dashboard/forbidden';
import { PageHeader } from '@/components/dashboard/page-header';
import { dashboardPage } from '@/server/dashboard/page';
import { TablesScreen } from './_components/tables-screen';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.tables');
  return { title: t('title') };
}

/** Tables & QR codes (spec §6.5). Waiters can view and download; managers and owners edit. */
export default async function TablesPage() {
  const page = await dashboardPage();
  if (!page.can('table:read')) return <Forbidden />;
  const t = await getTranslations('dashboard');
  return (
    <div className="space-y-6">
      <PageHeader title={t('tables.title')} description={t('tablesUi.subtitle')} />
      <TablesScreen
        venueId={page.venueId}
        venueName={page.venue.name}
        venueQrUrl={page.venue.qrUrl}
        venueQrToken={page.venue.qrToken}
        canWrite={page.can('table:write')}
      />
    </div>
  );
}
