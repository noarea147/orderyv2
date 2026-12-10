import { getTranslations } from 'next-intl/server';
import { requireRole } from '@/server/auth/session';
import { ContentEditor } from './content-editor';

export default async function AdminContentPage() {
  await requireRole('admin', '/admin/content');
  const t = await getTranslations('admin');
  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">{t('nav.content')}</h1>
        <p className="page-subtitle">{t('content.subtitle')}</p>
      </div>
      <ContentEditor />
    </div>
  );
}
