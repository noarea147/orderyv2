'use client';

import { formatTND, governorateName, isGovernorateCode, type PaymentDto } from '@ordery/shared';
import { useLocale } from 'next-intl';
import { useCallback, useMemo } from 'react';
import { api } from '@/lib/api-client';

/** Intl locale tag of a Ordery locale (dates / numbers in Tunisia). */
export function intlLocale(locale: string): string {
  return locale === 'ar' ? 'ar-TN' : `${locale}-TN`;
}

/** Locale-aware formatters for the growth pages (money in millimes, dates in Africa/Tunis). */
export function useGrowthFormat() {
  const locale = useLocale();
  return useMemo(() => {
    const tag = intlLocale(locale);
    const number = new Intl.NumberFormat(tag);
    return {
      locale,
      money: (millimes: number) => formatTND(millimes, locale),
      number: (n: number) => number.format(n),
      percent: (p: number) => `${new Intl.NumberFormat(tag, { maximumFractionDigits: 1 }).format(p)} %`,
      date: (iso: string) => new Date(iso).toLocaleDateString(tag, { dateStyle: 'medium', timeZone: 'Africa/Tunis' }),
      dateTime: (iso: string) =>
        new Date(iso).toLocaleString(tag, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Tunis' }),
      /** `YYYY-MM-DD` local date → short day label for chart axes. */
      day: (date: string) =>
        new Date(`${date}T12:00:00Z`).toLocaleDateString(tag, { day: 'numeric', month: 'short', timeZone: 'UTC' }),
      governorate: (code: string) =>
        isGovernorateCode(code) ? governorateName(code, locale === 'ar' || locale === 'en' ? locale : 'fr') : code,
    };
  }, [locale]);
}

/**
 * Starts a Konnect payment and redirects the browser to it. Returns false when the provider gave
 * no URL (nothing to do in the browser).
 */
export function useStartPayment() {
  return useCallback(async (paymentId: string, returnPath: string): Promise<boolean> => {
    const init = await api.post<PaymentDto>(`/payments/${paymentId}/init`, { returnUrl: returnPath });
    if (init.paymentUrl) {
      window.location.assign(init.paymentUrl);
      return true;
    }
    return false;
  }, []);
}

/** Change in percent between two values (null when there is nothing to compare with). */
export function deltaPercent(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}
