import { getTranslations } from 'next-intl/server';
import { requireRole } from '@/server/auth/session';
import { BoostsAdmin } from './boosts-admin';

export default async function AdminBoostsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireRole('admin', '/admin/boosts');
  const [t, sp] = await Promise.all([getTranslations('admin'), searchParams]);
  const tab = sp.tab === 'boosts' || sp.tab === 'caps' ? sp.tab : 'banners';
  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">{t('nav.boosts')}</h1>
        <p className="page-subtitle">{t('boosts.subtitle')}</p>
      </div>
      <BoostsAdmin initialTab={tab} />
    </div>
  );
}
