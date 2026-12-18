'use client';

import { toast } from '@ordery/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef } from 'react';

/**
 * Konnect sends the payer back to `returnUrl?payment=success|failed&paymentId=…`: show the outcome
 * once, refresh the data and clean the URL.
 */
export function PaymentReturnNotice({ invalidate }: { invalidate: readonly unknown[][] }) {
  const t = useTranslations('growth.payment');
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const done = useRef(false);
  const outcome = params.get('payment');

  useEffect(() => {
    if (!outcome || done.current) return;
    done.current = true;
    if (outcome === 'success') toast.success(t('success'));
    else toast.error(t('failed'));
    for (const key of invalidate) void queryClient.invalidateQueries({ queryKey: key });
    const rest = new URLSearchParams(params.toString());
    rest.delete('payment');
    rest.delete('paymentId');
    const query = rest.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }, [outcome, params, pathname, router, queryClient, invalidate, t]);

  return null;
}
