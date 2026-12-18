'use client';

import { Button, Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@ordery/ui';
import { Menu } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useState } from 'react';
import { Logo } from '@/components/logo';
import { GooglePlayBadge } from './google-play-badge';

/** Hamburger + drawer with the public navigation (below the `md` breakpoint). */
export function SiteMobileNav({
  links,
  menuLabel,
  loginLabel,
  signupLabel,
  signedIn,
  appDownloadUrl,
  badgeLocale,
}: {
  links: { href: string; label: string }[];
  menuLabel: string;
  loginLabel: string;
  signupLabel: string;
  signedIn: boolean;
  appDownloadUrl: string;
  badgeLocale: 'en' | 'fr' | 'ar';
}) {
  const [open, setOpen] = useState(false);
  const t = useTranslations('common');
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" className="md:hidden" aria-label={menuLabel}>
          <Menu aria-hidden="true" />
        </Button>
      </SheetTrigger>
      <SheetContent side="start" closeLabel={t('close')}>
        <SheetHeader>
          <SheetTitle asChild>
            <div>
              <Logo href={null} />
            </div>
          </SheetTitle>
        </SheetHeader>
        <nav aria-label={menuLabel} className="flex flex-col gap-1">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              onClick={() => setOpen(false)}
              className="flex min-h-11 items-center rounded-lg px-3 text-base font-semibold hover:bg-accent"
            >
              {link.label}
            </Link>
          ))}
        </nav>
        <div className="mt-4 flex justify-center">
          <GooglePlayBadge compact locale={badgeLocale} href={appDownloadUrl} className="h-12 w-auto" />
        </div>
        {signedIn ? null : (
          <div className="mt-auto grid gap-2">
            <Button asChild variant="outline">
              <Link href="/login" onClick={() => setOpen(false)}>
                {loginLabel}
              </Link>
            </Button>
            <Button asChild>
              <Link href="/signup" onClick={() => setOpen(false)}>
                {signupLabel}
              </Link>
            </Button>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
