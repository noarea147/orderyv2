import { prisma } from '@ordery/db';
import { EmptyState } from '@ordery/ui';
import { Lock } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { getSession, requireCurrentVenue } from '@/server/auth/session';
import { isAllowed } from '@/server/rbac';
import { SwapGuideScreen } from '../../_components/swap-guide';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('swapGuide');
  return { title: t('title') };
}

export default async function SwapGuidePage({ params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  const auth = await getSession();
  const venue = await requireCurrentVenue(auth);
  const order = await prisma.physicalMenuOrder.findUnique({ where: { id: orderId }, select: { venueId: true, kind: true } });
  if (!order || order.venueId !== venue.id || order.kind !== 'menu') notFound();
  const resource = { venueId: venue.id, businessId: venue.businessId };
  if (!isAllowed(auth, 'physical_menu:swap_guide', resource)) {
    const te = await getTranslations('errors');
    return <EmptyState icon={<Lock aria-hidden />} title={te('forbidden')} />;
  }
  return (
    <SwapGuideScreen
      orderId={orderId}
      venueId={venue.id}
      permissions={{
        markSynced: isAllowed(auth, 'physical_menu:mark_synced', resource),
        refill: isAllowed(auth, 'physical_menu:pay', resource),
        readOrder: isAllowed(auth, 'physical_menu:read', resource),
        reorder: isAllowed(auth, 'physical_menu:order', resource),
      }}
    />
  );
}
