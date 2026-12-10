import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Forbidden } from '@/components/dashboard/forbidden';
import { PageHeader } from '@/components/dashboard/page-header';
import { dashboardPage } from '@/server/dashboard/page';
import { MenuEditor } from './_components/menu-editor';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.menuEditor');
  return { title: t('title') };
}

/** Menu editor (spec §6.2). Waiters only see availability toggles; editors and managers edit everything. */
export default async function MenuPage() {
  const page = await dashboardPage();
  if (!page.can('menu:availability')) return <Forbidden />;
  const t = await getTranslations('dashboard');
  const write = page.can('menu:write');
  return (
    <div className="space-y-6">
      <PageHeader title={t('menuEditor.title')} description={write ? t('menuUi.subtitle') : t('menuUi.subtitleWaiter')} />
      <MenuEditor
        venueId={page.venueId}
        resetAtMidnight={page.venue.settings.resetAvailabilityAtMidnight}
        permissions={{
          write,
          bulk: page.can('menu:bulk_price'),
          import: page.can('menu:import'),
          translate: page.can('menu:translate'),
          settings: page.can('venue:settings'),
          swapGuide: page.can('physical_menu:swap_guide'),
        }}
      />
    </div>
  );
}
