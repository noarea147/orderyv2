'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { PaymentDto } from '@ordery/shared';
import {
  Badge,
  Button,
  buttonVariants,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  ErrorState,
  Skeleton,
  toast,
  type BadgeProps,
} from '@ordery/ui';
import { BarChart3, Megaphone } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/dashboard/confirm-dialog';
import { useErrorMessage } from '@/components/dashboard/hooks';
import { useGrowthFormat, useStartPayment } from '@/components/growth/format';
import { api } from '@/lib/api-client';
import { growthKeys, type BoostView } from './types';

export const BOOST_STATUS_VARIANT: Record<BoostView['displayStatus'], BadgeProps['variant']> = {
  pending_payment: 'warning',
  scheduled: 'secondary',
  live: 'success',
  ended: 'neutral',
  cancelled: 'neutral',
};

export function BoostStatusBadge({ status }: { status: BoostView['displayStatus'] }) {
  const t = useTranslations('growth.boosts.status');
  return <Badge variant={BOOST_STATUS_VARIANT[status]}>{t(status)}</Badge>;
}

/** Boosts of the venue: live first, with counters, pay / cancel / results. */
export function BoostList({ venueId, canPurchase }: { venueId: string; canPurchase: boolean }) {
  const t = useTranslations('growth.boosts');
  const td = useTranslations('dashboard.boosts');
  const tc = useTranslations('common');
  const fmt = useGrowthFormat();
  const errorMessage = useErrorMessage();
  const startPayment = useStartPayment();
  const queryClient = useQueryClient();
  const [cancelling, setCancelling] = useState<BoostView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const boosts = useQuery({
    queryKey: growthKeys.boosts(venueId),
    queryFn: () => api.get<{ items: BoostView[] }>('/biz/boosts', { query: { venueId } }),
  });

  async function pay(boost: BoostView) {
    setBusy(boost.id);
    try {
      const payment = await api.post<PaymentDto>(`/biz/boosts/${boost.id}/pay`, {});
      if (!(await startPayment(payment.id, `/dashboard/boosts/${boost.id}`))) toast.success(t('paymentStarted'));
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function cancel(boost: BoostView) {
    setBusy(boost.id);
    try {
      await api.post(`/biz/boosts/${boost.id}/cancel`, {});
      toast.success(t('cancelled'));
      await queryClient.invalidateQueries({ queryKey: growthKeys.boosts(venueId) });
      setCancelling(null);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('myBoosts')}</CardTitle>
      </CardHeader>
      <CardContent>
        {boosts.isPending ? (
          <div className="space-y-3">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        ) : boosts.isError ? (
          <ErrorState
            title={errorMessage(boosts.error)}
            action={
              <Button variant="outline" onClick={() => void boosts.refetch()}>
                {tc('retry')}
              </Button>
            }
          />
        ) : boosts.data.items.length === 0 ? (
          <EmptyState icon={<Megaphone className="size-8" aria-hidden />} title={td('empty')} description={t('emptyHint')} />
        ) : (
          <ul className="divide-y">
            {boosts.data.items.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-4 py-4">
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {td(`types.${b.type}`)}
                    <BoostStatusBadge status={b.displayStatus} />
                    {b.freePlanPerk ? <Badge variant="success">{t('perkApplied')}</Badge> : null}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {b.scope.kind === 'neighborhood' && b.scope.neighborhood ? b.scope.neighborhood : fmt.governorate(b.scope.governorate)}
                    {b.eventTitle ? ` · ${b.eventTitle}` : ''} · {t('window', { from: fmt.date(b.startsAt), to: fmt.date(b.endsAt) })}
                  </p>
                  <p className="text-sm">
                    {t('counters', { impressions: fmt.number(b.impressions), clicks: fmt.number(b.clicks), ctr: fmt.percent(b.ctrPercent) })}
                    {' · '}
                    {b.priceMillimes === 0 ? tc('free') : fmt.money(b.priceMillimes)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {b.displayStatus !== 'pending_payment' && b.displayStatus !== 'cancelled' ? (
                    <Link href={`/dashboard/boosts/${b.id}`} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                      <BarChart3 className="size-4" aria-hidden />
                      {td('results')}
                    </Link>
                  ) : null}
                  {canPurchase && b.displayStatus === 'pending_payment' ? (
                    <Button size="sm" disabled={busy === b.id} onClick={() => void pay(b)}>
                      {td('pay', { amount: fmt.money(b.priceMillimes) })}
                    </Button>
                  ) : null}
                  {canPurchase && (b.displayStatus === 'pending_payment' || b.displayStatus === 'scheduled') ? (
                    <Button size="sm" variant="ghost" disabled={busy === b.id} onClick={() => setCancelling(b)}>
                      {tc('cancel')}
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      <ConfirmDialog
        open={!!cancelling}
        onOpenChange={(open) => !open && setCancelling(null)}
        title={t('cancelTitle')}
        description={cancelling?.displayStatus === 'scheduled' ? t('cancelRefund') : t('cancelUnpaid')}
        confirmLabel={t('cancelConfirm')}
        loading={!!cancelling && busy === cancelling.id}
        onConfirm={() => cancelling && void cancel(cancelling)}
      />
    </Card>
  );
}
