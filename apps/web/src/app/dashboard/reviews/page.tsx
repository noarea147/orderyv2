import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Forbidden } from '@/components/dashboard/forbidden';
import { PageHeader } from '@/components/dashboard/page-header';
import { dashboardPage } from '@/server/dashboard/page';
import { ReviewsScreen } from './_components/reviews-screen';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.reviews');
  return { title: t('title') };
}

/** Reviews (spec §6.7): filters, public reply (one per review, editable), report, summary + trend. */
export default async function ReviewsPage({ searchParams }: { searchParams: Promise<{ replied?: string }> }) {
  const page = await dashboardPage();
  if (!page.can('review:reply')) return <Forbidden />;
  const t = await getTranslations('dashboard');
  const { replied } = await searchParams;
  return (
    <div className="space-y-6">
      <PageHeader title={t('reviews.title')} description={t('reviewsUi.subtitle')} />
      <ReviewsScreen
        venueId={page.venueId}
        initialReplied={replied === 'true' || replied === 'false' ? replied : 'all'}
        canReport={page.can('review:report_as_venue')}
      />
    </div>
  );
}
