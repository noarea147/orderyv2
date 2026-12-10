import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Forbidden } from '@/components/dashboard/forbidden';
import { dashboardPage } from '@/server/dashboard/page';
import { BoostResults } from './boost-results';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.boosts');
  return { title: t('results') };
}

/** Results of one boost: impressions, clicks, CTR, venue views vs the window before, daily chart. */
export default async function BoostResultsPage({ params }: { params: Promise<{ boostId: string }> }) {
  const page = await dashboardPage();
  if (!page.can('boost:read')) return <Forbidden />;
  const { boostId } = await params;
  return <BoostResults boostId={boostId} canPurchase={page.can('boost:purchase')} />;
}
