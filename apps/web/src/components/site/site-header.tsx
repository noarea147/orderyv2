import { hasDashboardAccess } from '@tawla/shared';
import { Button } from '@tawla/ui';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { LanguageSwitcher } from '@/components/language-switcher';
import { Logo } from '@/components/logo';
import { UserMenu } from '@/components/user-menu';
import { getSession } from '@/server/auth/session';
import { SiteMobileNav } from './site-mobile-nav';

export const SITE_NAV = [
  { href: '/explore', key: 'explore' },
  { href: '/#business', key: 'forBusinesses' },
  { href: '/business/pricing', key: 'pricing' },
] as const;

/** Header of the public site: brand, main links, language switcher, account. */
export async function SiteHeader() {
  const t = await getTranslations('nav');
  const { user, actor, isAdmin } = await getSession();
  const links = SITE_NAV.map((item) => ({ href: item.href, label: t(item.key) }));

  return (
    <header className="sticky top-0 z-40 border-b bg-background/90 backdrop-blur supports-[backdrop-filter]:bg-background/75">
      <div className="container flex h-16 items-center gap-3">
        <SiteMobileNav
          links={links}
          menuLabel={t('home')}
          loginLabel={t('login')}
          signupLabel={t('signup')}
          signedIn={Boolean(user)}
        />
        <Logo />
        <nav aria-label={t('home')} className="ms-6 hidden items-center gap-1 md:flex">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="rounded-lg px-3 py-2 text-sm font-semibold text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
            >
              {link.label}
            </Link>
          ))}
        </nav>
        <div className="ms-auto flex items-center gap-1.5">
          <LanguageSwitcher />
          {user ? (
            <UserMenu
              user={{ name: user.name, email: user.email, avatar: user.avatar }}
              showDashboard={hasDashboardAccess(actor) && !isAdmin}
              showAdmin={isAdmin}
            />
          ) : (
            <>
              <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
                <Link href="/login">{t('login')}</Link>
              </Button>
              <Button asChild size="sm" className="hidden sm:inline-flex">
                <Link href="/signup">{t('signup')}</Link>
              </Button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
