import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { env } from '@/server/env';

export const metadata: Metadata = { title: 'Dev tools', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

/** `/dev/*` exists only outside production (or with `E2E=1`): everything below 404s otherwise. */
export default function DevLayout({ children }: { children: ReactNode }) {
  if (!env.devToolsEnabled) notFound();
  return (
    <NextIntlClientProvider>
      <div className="min-h-dvh bg-muted/40">
        <div className="border-b bg-warning px-4 py-2 text-center text-xs font-bold text-warning-foreground">
          DEV TOOLS — not available in production
        </div>
        <main id="main" className="container max-w-4xl py-8">
          {children}
        </main>
      </div>
    </NextIntlClientProvider>
  );
}
