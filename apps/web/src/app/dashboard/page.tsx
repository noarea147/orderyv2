import { Badge, Button, Card, CardContent, CardHeader, CardTitle, EmptyState } from '@tawla/ui';
import { ArrowRight, Store } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { getCurrentVenue, requireUser } from '@/server/auth/session';
import { visibleSections } from './nav';

/**
 * Dashboard home — core placeholder. It already resolves the current venue and the sections the
 * user may open; the overview feature (KPIs, pending orders, checklist) replaces the body.
 */
export default async function DashboardHomePage() {
  const ctx = await requireUser('/dashboard');
  const t = await getTranslations('dashboard');
  const tLanding = await getTranslations('landing');
  const venue = await getCurrentVenue(ctx);

  if (!venue) {
    return (
      <div className="space-y-6">
        <h1 className="page-title">{t('overview.welcome', { name: ctx.user.name })}</h1>
        <EmptyState
          icon={<Store aria-hidden="true" />}
          title={t('onboarding.title')}
          description={tLanding('step1')}
          action={
            <Button asChild>
              <Link href="/dashboard/onboarding">{t('nav.addVenue')}</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const sections = visibleSections(ctx.actor, venue).filter((section) => section.key !== 'overview');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">{t('overview.welcome', { name: ctx.user.name })}</h1>
          <p className="page-subtitle">{venue.name}</p>
        </div>
        {venue.status === 'draft' ? <Badge variant="warning">{t('overview.draftBanner')}</Badge> : null}
        {venue.status === 'suspended' ? <Badge variant="destructive">{t('overview.suspendedBanner')}</Badge> : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {sections.map((section) => (
          <Link
            key={section.key}
            href={section.href}
            className="group rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Card className="h-full transition-shadow group-hover:shadow-lift">
              <CardHeader>
                <CardTitle className="text-base">{t(`nav.${section.key}`)}</CardTitle>
              </CardHeader>
              <CardContent>
                <ArrowRight className="size-4 text-secondary rtl-flip" aria-hidden="true" />
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
