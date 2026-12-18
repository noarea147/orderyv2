import Link from 'next/link';
import { prisma } from '@ordery/db';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Forbidden } from '@/components/dashboard/forbidden';
import { PageHeader } from '@/components/dashboard/page-header';
import { dashboardPage } from '@/server/dashboard/page';
import { SettingsScreen } from './_components/settings-screen';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.settings');
  return { title: t('title') };
}

/** Settings (spec §6.12): profile, amenities, socials, photos, ordering, languages, theme color, publish. */
export default async function SettingsPage() {
  const page = await dashboardPage();
  if (!page.can('venue:settings')) return <Forbidden />;
  const t = await getTranslations('dashboard');
  const business = page.can('business:delete')
    ? await prisma.business.findUnique({ where: { id: page.businessId }, select: { id: true, displayName: true } })
    : null;
  return (
    <div className="space-y-6">
      <PageHeader title={t('settings.title')} description={page.venue.name} />
      <Link className="inline-block font-semibold text-primary underline" href="/dashboard/loyalty">Configurer la fidélité</Link>
      <SettingsScreen
        initial={page.venue}
        orderingFeature={page.feature('ordering')}
        business={business}
        permissions={{
          update: page.can('venue:update'),
          publish: page.can('venue:publish'),
          settings: page.can('venue:settings'),
          photos: page.can('photo:write'),
          delete: page.can('venue:delete'),
        }}
      />
    </div>
  );
}
