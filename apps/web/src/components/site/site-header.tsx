import { hasDashboardAccess } from '@ordery/shared';
import { Button } from '@ordery/ui';
import { getLocale, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { LanguageSwitcher } from '@/components/language-switcher';
import { Logo } from '@/components/logo';
import { UserMenu } from '@/components/user-menu';
import { getSession } from '@/server/auth/session';
import { getAndroidAppUrl } from '@/lib/store-link';
import { GooglePlayBadge } from './google-play-badge';
import { SiteMobileNav } from './site-mobile-nav';

export const SITE_NAV = [
  { href: '/explore', key: 'explore' },
  { href: '/#business', key: 'forBusinesses' },
  { href: '/business/pricing', key: 'pricing' },
] as const;

/** Header of the public site: brand, main links, language switcher, account. */
export async function SiteHeader() {
  const [t, locale] = await Promise.all([getTranslations('nav'), getLocale()]);
  const { user, actor, isAdmin } = await getSession();
  const links = SITE_NAV.map((item) => ({ href: item.href, label: t(item.key) }));
  const androidUrl = getAndroidAppUrl();
  const badgeLocale = locale === 'ar' ? 'ar' : locale === 'fr' ? 'fr' : 'en';

  return (
    <header className="sticky top-0 z-40 border-b border-black/5 bg-white/95 backdrop-blur">
      <div className="container flex h-[4.5rem] items-center gap-3">
        <SiteMobileNav
          links={links}
          menuLabel={t('home')}
          loginLabel={t('login')}
          signupLabel={t('signup')}
          signedIn={Boolean(user)}
          badgeLocale={badgeLocale}
          appDownloadUrl={androidUrl}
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
          <GooglePlayBadge locale={badgeLocale} href={androidUrl} className="h-9 w-auto" linkClassName="hidden sm:inline-flex" />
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
