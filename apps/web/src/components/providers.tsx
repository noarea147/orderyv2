'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MoneyLocaleProvider, Toaster, TooltipProvider } from '@ordery/ui';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { isApiClientError } from '@/lib/api-client';

function makeQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        // Client errors (4xx) will not fix themselves: retry only network / server failures.
        retry: (failureCount, error) => {
          if (isApiClientError(error) && error.status >= 400 && error.status < 500) return false;
          return failureCount < 2;
        },
      },
      mutations: { retry: false },
    },
  });
}

/** Client-side providers mounted once in the root layout: TanStack Query, tooltips, toasts, money locale. */
export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(makeQueryClient);
  const t = useTranslations('common');
  const locale = useLocale();
  return (
    <QueryClientProvider client={queryClient}>
      <MoneyLocaleProvider locale={locale}>
        <TooltipProvider delayDuration={250}>{children}</TooltipProvider>
      </MoneyLocaleProvider>
      <Toaster closeLabel={t('close')} />
    </QueryClientProvider>
  );
}
