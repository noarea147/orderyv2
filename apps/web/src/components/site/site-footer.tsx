import { APP_NAME } from '@ordery/shared/constants';
import { getLocale, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { Logo } from '@/components/logo';
import { getAndroidAppUrl } from '@/lib/store-link';
import { GooglePlayBadge } from './google-play-badge';

/** Footer of the public site: tagline, product links, legal links, INPDP mention. */
export async function SiteFooter() {
  const [t, locale] = await Promise.all([getTranslations(), getLocale()]);
  const year = new Date().getFullYear();
  const androidUrl = getAndroidAppUrl();
  const badgeLocale = locale === 'ar' ? 'ar' : locale === 'fr' ? 'fr' : 'en';
  const columns = [
    {
      title: t('nav.explore'),
      links: [
        { href: '/explore', label: t('landing.findCta') },
        { href: '/#app', label: t('landing.downloadApp') },
      ],
    },
    {
      title: t('nav.forBusinesses'),
      links: [
        { href: '/signup?as=business', label: t('landing.businessCta') },
        { href: '/business/pricing', label: t('nav.pricing') },
        { href: '/dashboard', label: t('nav.dashboard') },
      ],
    },
    {
      title: t('profile.legal'),
      links: [
        { href: '/legal/terms', label: t('legal.terms') },
        { href: '/legal/privacy', label: t('legal.privacy') },
        { href: '/legal/sponsored', label: t('legal.sponsoredPolicy') },
        { href: '/account/delete', label: t('accountDelete.footerLink') },
      ],
    },
  ];

  return (
    <footer className="mt-16 border-t bg-card">
      <div className="container grid gap-10 py-12 md:grid-cols-[1.4fr_repeat(3,1fr)]">
        <div className="space-y-3">
          <Logo />
          <p className="max-w-xs text-sm text-muted-foreground">{t('common.tagline')}</p>
          <GooglePlayBadge locale={badgeLocale} href={androidUrl} className="h-10 w-auto" />
        </div>
        {columns.map((column) => (
          <nav key={column.title} aria-label={column.title} className="space-y-3">
            <h2 className="text-sm font-bold">{column.title}</h2>
            <ul className="space-y-2">
              {column.links.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="border-t">
        <div className="container flex flex-col gap-2 py-5 text-xs text-muted-foreground md:flex-row md:items-center md:justify-between">
          <p>
            © {year} {APP_NAME}. {t('legal.rights')}.
          </p>
          <p className="max-w-2xl md:text-end">{t('legal.sponsoredNotice')}</p>
        </div>
      </div>
    </footer>
  );
}
