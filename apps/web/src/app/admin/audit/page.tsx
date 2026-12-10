import { getTranslations } from 'next-intl/server';
import { requireRole } from '@/server/auth/session';
import { AuditViewer } from './audit-viewer';

export default async function AdminAuditPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireRole('admin', '/admin/audit');
  const [t, sp] = await Promise.all([getTranslations('admin'), searchParams]);
  const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : '');
  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">{t('nav.audit')}</h1>
        <p className="page-subtitle">{t('audit.subtitle')}</p>
      </div>
      <AuditViewer initial={{ entity: one(sp.entity), entityId: one(sp.entityId), action: one(sp.action), actor: one(sp.actor) }} />
    </div>
  );
}
