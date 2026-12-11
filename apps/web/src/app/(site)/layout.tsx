import { NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';
import type { ReactNode } from 'react';
import { SiteFooter } from '@/components/site/site-footer';
import { SiteHeader } from '@/components/site/site-header';
import { BACK_OFFICE_MESSAGE_KEYS, omitMessages } from '@/i18n/messages';

/**
 * Public shell (header + footer). Put every public page in this `(site)` group: `/`, `/explore`,
 * `/v/[slug]`, `/business/pricing`, `/legal/*`, the SEO listings `/[locale]/[type]/…`, auth pages.
 * The QR web menu (`/q/[qrToken]`) deliberately lives outside it: it has its own minimal chrome.
 */
export default async function SiteLayout({ children }: { children: ReactNode }) {
  const messages = omitMessages(await getMessages(), BACK_OFFICE_MESSAGE_KEYS);
  return (
    <NextIntlClientProvider messages={messages}>
      <div className="flex min-h-dvh flex-col">
        <SiteHeader />
        <main id="main" tabIndex={-1} className="flex-1 focus:outline-none">
          {children}
        </main>
        <SiteFooter />
      </div>
    </NextIntlClientProvider>
  );
}
