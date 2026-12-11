import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { ExternalLink } from 'lucide-react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { LanguageSwitcher } from '@/components/language-switcher';
import { NotificationBell } from '@/components/notification-bell';
import { AppShell, type ShellNavGroup } from '@/components/shell/app-shell';
import { VenueSwitcher } from '@/components/shell/venue-switcher';
import { UserMenu } from '@/components/user-menu';
import { getCurrentVenue, requireUser } from '@/server/auth/session';
import { visibleSections } from './nav';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('nav');
  return { title: t('dashboard'), robots: { index: false, follow: false } };
}

/**
 * Frame of the business dashboard. It only requires a signed-in user: pages decide what they need
 * (`requireCurrentVenue()` sends users without a venue to `/dashboard/onboarding`, which lives
 * inside this layout too — so the layout itself must never redirect there).
 */
export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const ctx = await requireUser('/dashboard');
  const t = await getTranslations('dashboard');
  const tNav = await getTranslations('nav');
  const venue = await getCurrentVenue(ctx);

  const sections = visibleSections(ctx.actor, venue);
  const groupOrder = ['daily', 'venue', 'growth', 'account'] as const;
  const groups: ShellNavGroup[] = groupOrder
    .map((group) => ({
      items: sections
        .filter((section) => section.group === group)
        .map((section) => ({ href: section.href, label: t(`nav.${section.key}`), icon: section.key })),
    }))
    .filter((group) => group.items.length > 0);

  const ownsBusiness = ctx.memberships.businesses.length > 0;

  return (
    <NextIntlClientProvider>
      <AppShell
        root="/dashboard"
        navLabel={tNav('dashboard')}
        groups={groups}
        sidebarTop={
          <VenueSwitcher
            venues={ctx.memberships.venues.map((v) => ({ id: v.id, name: v.name, status: v.status, role: v.role }))}
            currentId={venue?.id ?? null}
            canAddVenue={ownsBusiness}
          />
        }
        sidebarBottom={
          venue && venue.status === 'published' ? (
            <Link
              href={`/v/${venue.slug}`}
              target="_blank"
              rel="noopener"
              className="flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-semibold text-sidebar-muted hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
            >
              <ExternalLink className="size-4 rtl-flip" aria-hidden="true" />
              {t('nav.viewPublicPage')}
            </Link>
          ) : null
        }
        topbarStart={venue ? <p className="truncate text-sm font-bold">{venue.name}</p> : null}
        topbarEnd={
          <>
            <NotificationBell />
            <LanguageSwitcher />
            <UserMenu
              user={{ name: ctx.user.name, email: ctx.user.email, avatar: ctx.user.avatar }}
              showDashboard={false}
              showAdmin={ctx.isAdmin}
            />
          </>
        }
      >
        {children}
      </AppShell>
    </NextIntlClientProvider>
  );
}
