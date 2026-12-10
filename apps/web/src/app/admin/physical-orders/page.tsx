import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireRole } from '@/server/auth/session';
import { FulfilmentQueue } from './queue';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('physicalMenu.admin');
  return { title: t('queueTitle') };
}

export default async function PhysicalOrdersPage() {
  await requireRole('admin', '/admin/physical-orders');
  const t = await getTranslations('physicalMenu.admin');
  return (
    <div className="space-y-4">
      <h1 className="page-title">{t('queueTitle')}</h1>
      <FulfilmentQueue />
    </div>
  );
}
