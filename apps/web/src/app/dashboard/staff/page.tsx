import { Button, EmptyState } from '@ordery/ui';
import { Users } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { Forbidden } from '@/components/dashboard/forbidden';
import { PageHeader } from '@/components/dashboard/page-header';
import { dashboardPage } from '@/server/dashboard/page';
import { StaffScreen } from './_components/staff-screen';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.staff');
  return { title: t('title') };
}

/** Staff (spec §6.11): invite by email or phone with a role, pending invitations, change role, remove. */
export default async function StaffPage() {
  const page = await dashboardPage();
  if (!page.can('staff:read')) return <Forbidden />;
  const t = await getTranslations('dashboard');
  return (
    <div className="space-y-6">
      <PageHeader title={t('staff.title')} description={t('staffUi.subtitle')} />
      {page.feature('staff') ? (
        <StaffScreen venueId={page.venueId} venueName={page.venue.name} canManage={page.can('staff:manage')} />
      ) : (
        <EmptyState
          icon={<Users aria-hidden="true" />}
          title={t('staff.planRequired')}
          description={t('staffUi.planPitch')}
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
