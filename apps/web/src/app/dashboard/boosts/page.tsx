import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Forbidden } from '@/components/dashboard/forbidden';
import { PageHeader } from '@/components/dashboard/page-header';
import { dashboardPage } from '@/server/dashboard/page';
import { BoostsScreen } from './_components/boosts-screen';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.boosts');
  return { title: t('title') };
}

/** Boosts & sponsored banners (spec §6.9): buy flow with live quote, list, results, banner campaigns. */
export default async function BoostsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const page = await dashboardPage();
  if (!page.can('boost:read')) return <Forbidden />;
  const t = await getTranslations();
  const { tab } = await searchParams;
  return (
    <div className="space-y-6">
      <PageHeader title={t('dashboard.boosts.title')} description={t('growth.boosts.subtitle')} />
      <BoostsScreen
        venueId={page.venueId}
        venueName={page.venue.name}
        published={page.venue.status === 'published'}
        canPurchase={page.can('boost:purchase') && page.feature('boosts')}
        canSubmitBanner={page.can('banner:submit') && page.feature('banners')}
        canReadBanners={page.can('banner:read')}
        initialTab={tab === 'banners' ? 'banners' : 'boosts'}
      />
    </div>
  );
}
