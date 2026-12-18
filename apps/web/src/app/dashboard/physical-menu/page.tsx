import { EmptyState } from '@ordery/ui';
import { Lock } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { getSession, requireCurrentVenue } from '@/server/auth/session';
import { isAllowed } from '@/server/rbac';
import { PhysicalMenuList } from './_components/list';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('physicalMenu');
  return { title: t('title') };
}

export default async function PhysicalMenuPage() {
  const auth = await getSession();
  const venue = await requireCurrentVenue(auth);
  const resource = { venueId: venue.id, businessId: venue.businessId };
  if (!isAllowed(auth, 'physical_menu:swap_guide', resource)) {
    const te = await getTranslations('errors');
    return <EmptyState icon={<Lock aria-hidden />} title={te('forbidden')} />;
  }
  const t = await getTranslations('physicalMenu');
  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">{t('title')}</h1>
        <p className="page-subtitle">{t('intro')}</p>
      </div>
      <PhysicalMenuList
        venueId={venue.id}
        canOrder={isAllowed(auth, 'physical_menu:order', resource)}
        canRead={isAllowed(auth, 'physical_menu:read', resource)}
      />
    </div>
  );
}
