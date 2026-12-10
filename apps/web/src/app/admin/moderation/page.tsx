import { getTranslations } from 'next-intl/server';
import { requireRole } from '@/server/auth/session';
import { ModerationQueue, type QueueFilter } from './queue';

const FILTERS: QueueFilter[] = ['open', 'reported', 'flagged', 'hidden', 'all'];

export default async function AdminModerationPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireRole('admin', '/admin/moderation');
  const [t, sp] = await Promise.all([getTranslations('admin'), searchParams]);
  const filter = FILTERS.find((f) => f === sp.filter) ?? 'open';
  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">{t('nav.moderation')}</h1>
        <p className="page-subtitle">{t('moderation.subtitle')}</p>
      </div>
      <ModerationQueue initialFilter={filter} />
    </div>
  );
}
