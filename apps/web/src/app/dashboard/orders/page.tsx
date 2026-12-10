import { hasFeature } from '@tawla/shared';
import { EmptyState } from '@tawla/ui';
import { Lock } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { getSession, requireCurrentVenue } from '@/server/auth/session';
import { getBusinessPlan } from '@/server/plan';
import { isAllowed } from '@/server/rbac';
import { OrdersScreen } from './_components/orders-screen';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.orders');
  return { title: t('title') };
}

export default async function OrdersPage() {
  const auth = await getSession();
  const venue = await requireCurrentVenue(auth);
  const t = await getTranslations('dashboard.orders');
  const resource = { venueId: venue.id, businessId: venue.businessId };
  if (!isAllowed(auth, 'order:board', resource)) {
    const te = await getTranslations('errors');
    return <EmptyState icon={<Lock aria-hidden />} title={te('forbidden')} />;
  }
  const plan = await getBusinessPlan(venue.businessId);
  return (
    <div className="space-y-4">
      <h1 className="page-title">{t('title')}</h1>
      <OrdersScreen
        venueId={venue.id}
        venueName={venue.name}
        permissions={{
          settings: isAllowed(auth, 'venue:settings', resource),
          history: isAllowed(auth, 'order:history', resource),
          export: isAllowed(auth, 'order:export', resource),
        }}
        features={{
          ordering: hasFeature(plan.limits, 'ordering'),
          csvExport: hasFeature(plan.limits, 'csvExport'),
        }}
      />
    </div>
  );
}
