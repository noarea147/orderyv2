import type { ReactNode } from 'react';
import { SiteFooter } from '@/components/site/site-footer';
import { SiteHeader } from '@/components/site/site-header';

/**
 * Public shell (header + footer). Put every public page in this `(site)` group: `/`, `/explore`,
 * `/v/[slug]`, `/business/pricing`, `/legal/*`, the SEO listings `/[locale]/[type]/…`, auth pages.
 * The QR web menu (`/q/[qrToken]`) deliberately lives outside it: it has its own minimal chrome.
 */
export default function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <main id="main" tabIndex={-1} className="flex-1 focus:outline-none">
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}
