import { Button, EmptyState } from '@ordery/ui';
import { PartyPopper } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { Forbidden } from '@/components/dashboard/forbidden';
import { PageHeader } from '@/components/dashboard/page-header';
import { dashboardPage } from '@/server/dashboard/page';
import { EventsScreen } from './_components/events-screen';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.events');
  return { title: t('title') };
}

/** Events (spec §6.4): CRUD, recurrence, publish → followers notified, past events archived. */
export default async function EventsPage() {
  const page = await dashboardPage();
  if (!page.can('event:write')) return <Forbidden />;
  const t = await getTranslations('dashboard');
  return (
    <div className="space-y-6">
      <PageHeader title={t('events.title')} description={t('eventsUi.subtitle')} />
      {page.feature('events') ? (
        <EventsScreen venueId={page.venueId} venuePublished={page.venue.status === 'published'} />
      ) : (
        <EmptyState
          icon={<PartyPopper aria-hidden="true" />}
          title={t('events.planRequired')}
          description={t('eventsUi.planPitch')}
          action={
            page.can('subscription:manage') ? (
              <Button asChild>
                <Link href="/dashboard/billing">{t('ui.upgrade')}</Link>
              </Button>
            ) : undefined
          }
        />
      )}
    </div>
  );
}
