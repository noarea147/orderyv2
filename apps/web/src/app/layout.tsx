import { APP_NAME, dirOf } from '@ordery/shared';
import type { Metadata, Viewport } from 'next';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getMessages, getTranslations } from 'next-intl/server';
import { Cairo, Inter } from 'next/font/google';
import type { ReactNode } from 'react';
import { Providers } from '@/components/providers';
import { ROOT_MESSAGE_KEYS, pickMessages } from '@/i18n/messages';
import './globals.css';

// Inter for Latin text, Cairo for Arabic (and as the Arabic fallback inside Latin pages).
const inter = Inter({
  subsets: ['latin', 'latin-ext'],
  variable: '--font-sans',
  display: 'swap',
});
const cairo = Cairo({
  subsets: ['arabic', 'latin'],
  variable: '--font-arabic',
  display: 'swap',
});

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('common');
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';
  return {
    metadataBase: new URL(appUrl),
    title: { default: `${APP_NAME} — ${t('tagline')}`, template: `%s · ${APP_NAME}` },
    description: t('tagline'),
    applicationName: APP_NAME,
    openGraph: { siteName: APP_NAME, type: 'website' },
  };
}

export const viewport: Viewport = {
  themeColor: '#fffaf5',
  width: 'device-width',
  initialScale: 1,
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await getLocale();
  // Only the namespaces of root-level client components; route groups add their own catalogue.
  const messages = pickMessages(await getMessages(), ROOT_MESSAGE_KEYS);
  const t = await getTranslations('nav');
  return (
    <html lang={locale} dir={dirOf(locale)} className={`${inter.variable} ${cairo.variable}`}>
      <body className="min-h-dvh bg-background font-sans text-foreground antialiased">
        <a href="#main" className="skip-link">
          {t('skipToContent')}
        </a>
        <NextIntlClientProvider locale={locale} messages={messages}>
          <Providers>{children}</Providers>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
