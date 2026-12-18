'use client';

import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  toast,
} from '@ordery/ui';
import { BellRing, ReceiptText } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { api, isApiClientError } from '@/lib/api-client';

interface ServiceRequestDto {
  id: string;
  type: 'call_waiter' | 'bill';
  status: 'open' | 'acknowledged';
}

/**
 * "Call the waiter" and "Request the bill" (table QR only). The request appears live in the
 * order board's service lane; this component polls its state so the guest sees "on the way".
 */
export function ServiceButtons({ qrToken }: { qrToken: string }) {
  const t = useTranslations('ordering.qr');
  const tc = useTranslations();
  const [pending, setPending] = useState<ServiceRequestDto | null>(null);
  const [billOpen, setBillOpen] = useState(false);
  const [sending, setSending] = useState<'call_waiter' | 'bill' | null>(null);

  useEffect(() => {
    if (!pending || pending.status !== 'open') return;
    const id = setInterval(async () => {
      try {
        const fresh = await api.get<ServiceRequestDto>(`/service-requests/${pending.id}`, { query: { qrToken } });
        if (fresh.status !== 'open') {
          setPending(fresh);
          toast.success(t('serviceAck'));
        }
      } catch {
        // keep polling; the request stays valid
      }
    }, 5000);
    return () => clearInterval(id);
  }, [pending, qrToken, t]);

  const send = async (type: 'call_waiter' | 'bill', paymentPreference?: 'cash' | 'card') => {
    setSending(type);
    try {
      const request = await api.post<ServiceRequestDto>('/service-requests', { qrToken, type, paymentPreference });
      setPending(request);
      toast.success(type === 'bill' ? t('billRequested') : t('waiterCalled'));
    } catch (error) {
      toast.error(isApiClientError(error) && error.code === 'RATE_LIMITED' ? tc('errors.rateLimited') : tc('errors.generic'));
    } finally {
      setSending(null);
      setBillOpen(false);
    }
  };

  const waiting = pending?.status === 'open';

  return (
    <>
      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="flex-1 bg-card"
          loading={sending === 'call_waiter'}
          onClick={() => send('call_waiter')}
          data-testid="call-waiter"
        >
          <BellRing aria-hidden />
          {waiting && pending?.type === 'call_waiter' ? t('waiterCalledShort') : t('callWaiter')}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="flex-1 bg-card"
          loading={sending === 'bill'}
          onClick={() => setBillOpen(true)}
          data-testid="request-bill"
        >
          <ReceiptText aria-hidden />
          {waiting && pending?.type === 'bill' ? t('billRequestedShort') : t('requestBill')}
        </Button>
      </div>
      <Dialog open={billOpen} onOpenChange={setBillOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{t('requestBill')}</DialogTitle>
            <DialogDescription>{t('payBy')}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="grid grid-cols-2 gap-2 sm:space-x-0">
            <Button type="button" variant="outline" size="lg" onClick={() => send('bill', 'cash')}>
              {t('cash')}
            </Button>
            <Button type="button" variant="outline" size="lg" onClick={() => send('bill', 'card')}>
              {t('card')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
