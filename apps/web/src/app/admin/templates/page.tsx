import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireRole } from '@/server/auth/session';
import { TemplatesManager } from './manager';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('physicalMenu.admin');
  return { title: t('templatesTitle') };
}

export default async function TemplatesPage() {
  await requireRole('admin', '/admin/templates');
  const t = await getTranslations('physicalMenu.admin');
  return (
    <div className="space-y-4">
      <h1 className="page-title">{t('templatesTitle')}</h1>
      <TemplatesManager />
    </div>
  );
}
