'use client';

import { LOCALES, type Locale } from '@ordery/shared/i18n';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  cn,
} from '@ordery/ui';
import { Languages } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { usePathname, useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { setLocaleAction } from '@/i18n/actions';
import { localeFromPath, switchPathLocale } from '@/i18n/config';

const SHORT: Record<Locale, string> = { fr: 'FR', ar: 'ع', en: 'EN' };

/**
 * FR / AR / EN switcher. Stores the choice in the `ordery_locale` cookie (and on the user's
 * profile), then re-renders the page in the new language and direction. On `/<locale>/…` SEO
 * pages it navigates to the same page under the other locale prefix.
 */
export function LanguageSwitcher({
  tone = 'default',
  locales = LOCALES,
  className,
}: {
  /** `inverse` for dark surfaces. */
  tone?: 'default' | 'inverse';
  /** Languages offered (QR menu: the ones the venue shows). Nothing is rendered for a single one. */
  locales?: readonly Locale[];
  className?: string;
}) {
  const locale = useLocale() as Locale;
  const t = useTranslations('common');
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();

  const change = (next: string) => {
    if (next === locale) return;
    startTransition(async () => {
      await setLocaleAction(next);
      if (localeFromPath(pathname)) router.replace(switchPathLocale(pathname, next as Locale));
      else router.refresh();
    });
  };

  if (locales.length < 2) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          disabled={pending}
          aria-label={`${t('language')}: ${t(`languages.${locale}`)}`}
          className={cn(
            'gap-1.5 px-2.5',
            tone === 'inverse' && 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground',
            className,
          )}
        >
          <Languages aria-hidden="true" />
          <span className="text-xs font-bold">{SHORT[locale]}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="min-w-[10rem]">
        <DropdownMenuRadioGroup value={locale} onValueChange={change}>
          {locales.map((code) => (
            <DropdownMenuRadioItem key={code} value={code} lang={code} dir={code === 'ar' ? 'rtl' : 'ltr'}>
              {t(`languages.${code}`)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
