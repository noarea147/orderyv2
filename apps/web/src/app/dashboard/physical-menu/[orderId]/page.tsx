import { prisma } from '@ordery/db';
import { EmptyState } from '@ordery/ui';
import { Lock } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { getSession, requireCurrentVenue } from '@/server/auth/session';
import { isAllowed } from '@/server/rbac';
import { OrderDetail } from '../_components/order-detail';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('physicalMenu');
  return { title: t('title') };
}

export default async function PhysicalMenuOrderPage({ params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  const auth = await getSession();
  const venue = await requireCurrentVenue(auth);
  const order = await prisma.physicalMenuOrder.findUnique({ where: { id: orderId }, select: { venueId: true } });
  if (!order || order.venueId !== venue.id) notFound();
  const resource = { venueId: venue.id, businessId: venue.businessId };
  if (!isAllowed(auth, 'physical_menu:read', resource)) {
    const te = await getTranslations('errors');
    return <EmptyState icon={<Lock aria-hidden />} title={te('forbidden')} />;
  }
  return (
    <OrderDetail
      orderId={orderId}
      venueId={venue.id}
      permissions={{
        order: isAllowed(auth, 'physical_menu:order', resource),
        approve: isAllowed(auth, 'physical_menu:approve_proof', resource),
        pay: isAllowed(auth, 'physical_menu:pay', resource),
      }}
    />
  );
}
