import Link from 'next/link';
import { Button } from '@ordery/ui';
import { getTranslations } from 'next-intl/server';
import { requireRole } from '@/server/auth/session';
import { VenuesAdmin } from './venues-admin';

export default async function AdminVenuesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireRole('admin', '/admin/venues');
  const [t, sp] = await Promise.all([getTranslations('admin'), searchParams]);
  const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : undefined);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">{t('nav.venues')}</h1>
        <p className="page-subtitle">{t('venues.subtitle')}</p>
      </div>
      <Button asChild><Link href="/admin/venues/new">{(await getTranslations('merchantSetup'))('create')}</Link></Button>
      <VenuesAdmin initial={{ status: one(sp.status), verified: one(sp.verified), q: one(sp.q) }} />
    </div>
  );
}
