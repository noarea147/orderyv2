import { paymentStatusSchema, physicalMenuStatusSchema } from '@ordery/shared';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireRole } from '@/server/auth/session';
import { FulfilmentQueue } from './queue';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('physicalMenu.admin');
  return { title: t('queueTitle') };
}

/** `?status=` / `?paymentStatus=` preset the filters (links of the admin dashboard). */
export default async function PhysicalOrdersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireRole('admin', '/admin/physical-orders');
  const t = await getTranslations('physicalMenu.admin');
  const query = await searchParams;
  const status = physicalMenuStatusSchema.safeParse(query.status).data ?? '';
  const paymentStatus = paymentStatusSchema.safeParse(query.paymentStatus).data ?? '';
  return (
    <div className="space-y-4">
      <h1 className="page-title">{t('queueTitle')}</h1>
      <FulfilmentQueue key={`${status}:${paymentStatus}`} initialStatus={status} initialPaymentStatus={paymentStatus} />
    </div>
  );
}
