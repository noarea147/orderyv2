import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireRole } from '@/server/auth/session';
import { FulfilmentDetail } from '../detail';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('physicalMenu.admin');
  return { title: t('queueTitle') };
}

export default async function PhysicalOrderAdminPage({ params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  await requireRole('admin', `/admin/physical-orders/${orderId}`);
  return <FulfilmentDetail orderId={orderId} />;
}
