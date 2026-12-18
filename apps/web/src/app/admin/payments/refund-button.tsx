'use client';

import { Button, toast } from '@ordery/ui';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, errorMessageKey } from '@/lib/api-client';

/** The admin returned the money (Konnect back-office): records the payment as refunded. */
export function RefundButton({ paymentId }: { paymentId: string }) {
  const t = useTranslations();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const refund = async () => {
    if (!window.confirm(t('admin.payments.confirm'))) return;
    setBusy(true);
    try {
      await api.post(`/admin/payments/${paymentId}/refund`, {});
      toast.success(t('admin.payments.done'));
      router.refresh();
    } catch (error) {
      toast.error(t(errorMessageKey(error)));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button type="button" size="sm" variant="outline" loading={busy} onClick={() => void refund()}>
      {t('admin.payments.markRefunded')}
    </Button>
  );
}
