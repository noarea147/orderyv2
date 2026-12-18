import { Badge } from '@ordery/ui';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { LanguageSwitcher } from '@/components/language-switcher';
import { AppShell, type ShellNavGroup } from '@/components/shell/app-shell';
import { UserMenu } from '@/components/user-menu';
import { requireRole } from '@/server/auth/session';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('nav');
  return { title: t('admin'), robots: { index: false, follow: false } };
}

/** Frame of the admin back-office. Non-admins get a 404 (the area's existence is not advertised). */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const ctx = await requireRole('admin', '/admin');
  const t = await getTranslations('admin.nav');
  const tNav = await getTranslations('nav');

  const groups: ShellNavGroup[] = [
    {
      items: [
        { href: '/admin', label: t('dashboard'), icon: 'overview' },
        { href: '/admin/venues', label: t('venues'), icon: 'venues' },
        { href: '/admin/moderation', label: t('moderation'), icon: 'moderation' },
        { href: '/admin/users', label: t('users'), icon: 'users' },
      ],
    },
    {
      items: [
        { href: '/admin/boosts', label: t('boosts'), icon: 'boosts' },
        { href: '/admin/physical-orders', label: t('physicalOrders'), icon: 'physicalMenu' },
        { href: '/admin/templates', label: t('templates'), icon: 'templates' },
        { href: '/admin/payments', label: t('payments'), icon: 'billing' },
      ],
    },
    {
      items: [
        { href: '/admin/plans', label: t('plans'), icon: 'plans' },
        { href: '/admin/content', label: t('content'), icon: 'content' },
        { href: '/admin/audit', label: t('audit'), icon: 'audit' },
      ],
    },
  ];

  return (
    <NextIntlClientProvider>
      <AppShell
        root="/admin"
        navLabel={tNav('admin')}
        groups={groups}
        sidebarTop={
          <div className="px-1">
            <Badge variant="warning">{tNav('admin')}</Badge>
          </div>
        }
        topbarStart={<p className="truncate text-sm font-bold">{tNav('admin')}</p>}
        topbarEnd={
          <>
            <LanguageSwitcher />
            <UserMenu
              user={{ name: ctx.user.name, email: ctx.user.email, avatar: ctx.user.avatar }}
              showDashboard={false}
              showAdmin={false}
            />
          </>
        }
      >
        {children}
      </AppShell>
    </NextIntlClientProvider>
  );
}
