import { getTranslations } from 'next-intl/server';
import { requireRole } from '@/server/auth/session';
import { UsersAdmin } from './users-admin';

export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await requireRole('admin', '/admin/users');
  const [t, sp] = await Promise.all([getTranslations('admin'), searchParams]);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">{t('nav.users')}</h1>
        <p className="page-subtitle">{t('users.subtitle')}</p>
      </div>
      <UsersAdmin initialQ={typeof sp.q === 'string' ? sp.q : undefined} currentUserId={ctx.user.id} />
    </div>
  );
}
