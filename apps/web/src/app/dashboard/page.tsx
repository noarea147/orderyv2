import { Button, EmptyState } from '@ordery/ui';
import { Store } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { getCurrentVenue, requireUser } from '@/server/auth/session';
import { serverNow } from '@/server/clock';
import { dashboardOverview } from '@/server/dashboard/overview';
import { DashboardHome } from './_components/dashboard-home';
import { visibleSections } from './nav';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.nav');
  return { title: t('overview') };
}

/** Dashboard home: today's snapshot, completeness checklist and next best actions. */
export default async function DashboardHomePage() {
  const ctx = await requireUser('/dashboard');
  const t = await getTranslations('dashboard');
  const venue = await getCurrentVenue(ctx);

  if (!venue) {
    return (
      <div className="space-y-6">
        <h1 className="page-title">{t('overview.welcome', { name: ctx.user.name })}</h1>
        <EmptyState
          icon={<Store aria-hidden="true" />}
          title={t('onboarding.title')}
          description={t('home.noVenue')}
          action={
            <Button asChild size="lg">
              <Link href="/dashboard/onboarding">{t('home.startOnboarding')}</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const now = await serverNow();
  const overview = JSON.parse(JSON.stringify(await dashboardOverview(venue.id, ctx.actor, now)));
  const sections = visibleSections(ctx.actor, venue)
    .filter((section) => section.key !== 'overview')
    .map((section) => ({ key: section.key, href: section.href }));

  return (
    <DashboardHome
      venueId={venue.id}
      userName={ctx.user.name}
      initial={overview}
      sections={sections}
      canOwn={ctx.memberships.businesses.length > 0}
    />
  );
}
