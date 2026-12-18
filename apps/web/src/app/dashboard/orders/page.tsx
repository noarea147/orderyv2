import Link from 'next/link';
import { hasFeature } from '@ordery/shared';
import { EmptyState } from '@ordery/ui';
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

export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ station?: string }> }) {
  const { station } = await searchParams;
  const auth = await getSession();
  const venue = await requireCurrentVenue(auth);
  const t = await getTranslations('dashboard.orders');
  const resource = { venueId: venue.id, businessId: venue.businessId };
  if (!isAllowed(auth, 'order:board', resource)) {
    const te = await getTranslations('errors');
    return <EmptyState icon={<Lock aria-hidden />} title={te('forbidden')} />;
  }
  const plan = await getBusinessPlan(venue.businessId);
  const selected = station === 'waiter' || station === 'pos' || station === 'prep' ? station : null;
  const ordering = hasFeature(plan.limits, 'ordering');
  return (
    <div className={selected && ordering ? undefined : 'space-y-4'}>
      {(!selected || !ordering) && <h1 className="page-title">{t('title')}</h1>}
      {!selected && <Link className="inline-block font-semibold text-primary underline" href="/dashboard/loyalty">Fidélité · Scanner une carte</Link>}
      <OrdersScreen
        key={venue.id}
        venueSlug={venue.slug}
        station={selected}
        venueId={venue.id}
        venueName={venue.name}
        permissions={{
          settings: isAllowed(auth, 'venue:settings', resource),
          history: isAllowed(auth, 'order:history', resource),
          export: isAllowed(auth, 'order:export', resource),
        }}
        features={{
          ordering,
          csvExport: hasFeature(plan.limits, 'csvExport'),
        }}
      />
    </div>
  );
}
