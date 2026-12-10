import { getTranslations } from 'next-intl/server';
import { requireRole } from '@/server/auth/session';
import { ConfigEditor } from './config-editor';

export default async function AdminPlansPage() {
  await requireRole('admin', '/admin/plans');
  const t = await getTranslations('admin');
  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">{t('nav.plans')}</h1>
        <p className="page-subtitle">{t('plans.subtitle')}</p>
      </div>
      <ConfigEditor />
    </div>
  );
}
