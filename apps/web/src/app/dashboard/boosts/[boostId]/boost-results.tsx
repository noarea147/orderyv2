'use client';

import { useQuery } from '@tanstack/react-query';
import type { PaymentDto } from '@ordery/shared';
import { Badge, Button, buttonVariants, Card, CardContent, CardHeader, CardTitle, ErrorState, Skeleton, toast } from '@ordery/ui';
import { ArrowLeft } from 'lucide-react';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { Suspense, useState } from 'react';
import { PageHeader } from '@/components/dashboard/page-header';
import { useErrorMessage } from '@/components/dashboard/hooks';
import { useGrowthFormat, useStartPayment } from '@/components/growth/format';
import { PaymentReturnNotice } from '@/components/growth/payment-return';
import { api } from '@/lib/api-client';
import { BoostStatusBadge } from '../_components/boost-list';
import { growthKeys, type BoostResultsView } from '../_components/types';

const ResultsChart = dynamic(() => import('./results-chart'), { ssr: false, loading: () => <Skeleton className="h-72 w-full" /> });

export function BoostResults({ boostId, canPurchase }: { boostId: string; canPurchase: boolean }) {
  const t = useTranslations('growth.boosts');
  const td = useTranslations('dashboard.boosts');
  const tc = useTranslations('common');
  const fmt = useGrowthFormat();
  const errorMessage = useErrorMessage();
  const startPayment = useStartPayment();
  const [paying, setPaying] = useState(false);
  const results = useQuery({
    queryKey: growthKeys.boostResults(boostId),
    queryFn: () => api.get<BoostResultsView>(`/biz/boosts/${boostId}/results`),
    refetchInterval: 60_000,
  });

  const back = (
    <Link href="/dashboard/boosts" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
      <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden />
      {t('backToBoosts')}
    </Link>
  );

  if (results.isPending) return <Skeleton className="h-96 w-full" />;
  if (results.isError) {
    return (
      <div className="space-y-4">
        {back}
        <ErrorState
          title={errorMessage(results.error)}
          action={
            <Button variant="outline" onClick={() => void results.refetch()}>
              {tc('retry')}
            </Button>
          }
        />
      </div>
    );
  }
  const r = results.data;
  const b = r.boost;
  const area = b.scope.kind === 'neighborhood' && b.scope.neighborhood ? b.scope.neighborhood : fmt.governorate(b.scope.governorate);
  const kpis = [
    { label: td('impressions'), value: fmt.number(b.impressions) },
    { label: td('clicks'), value: fmt.number(b.clicks) },
    { label: t('ctr'), value: fmt.percent(r.ctrPercent) },
    {
      label: td('resultingViews'),
      value: fmt.number(r.resultingVenueViews),
      hint:
        r.venueViewsLiftPercent === null
          ? t('noBaseline')
          : t('vsBefore', { value: `${r.venueViewsLiftPercent > 0 ? '+' : ''}${fmt.percent(r.venueViewsLiftPercent)}`, before: fmt.number(r.previousVenueViews) }),
    },
  ];

  return (
    <div className="space-y-6">
      <Suspense fallback={null}>
        <PaymentReturnNotice invalidate={[[...growthKeys.boostResults(boostId)]]} />
      </Suspense>
      {back}
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            {td(`types.${b.type}`)} <BoostStatusBadge status={b.displayStatus} /> <Badge variant="sponsored">{tc('sponsored')}</Badge>
          </span>
        }
        description={`${b.venueName} · ${area}${b.eventTitle ? ` · ${b.eventTitle}` : ''} · ${t('window', { from: fmt.dateTime(b.startsAt), to: fmt.dateTime(b.endsAt) })}`}
        actions={
          canPurchase && b.displayStatus === 'pending_payment' ? (
            <Button
              disabled={paying}
              onClick={async () => {
                setPaying(true);
                try {
                  const payment = await api.post<PaymentDto>(`/biz/boosts/${b.id}/pay`, {});
                  if (!(await startPayment(payment.id, `/dashboard/boosts/${b.id}`))) toast.success(t('paymentStarted'));
                } catch (error) {
                  toast.error(errorMessage(error));
                } finally {
                  setPaying(false);
                }
              }}
            >
              {td('pay', { amount: fmt.money(b.priceMillimes) })}
            </Button>
          ) : null
        }
      />
      {b.displayStatus === 'pending_payment' ? (
        <p role="status" className="rounded-lg bg-warning/15 p-4 text-sm">
          {t('awaitingPayment')}
        </p>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpis.map((k) => (
          <Card key={k.label}>
            <CardContent className="space-y-1 p-5">
              <p className="text-sm text-muted-foreground">{k.label}</p>
              <p className="text-2xl font-bold tabular-nums">{k.value}</p>
              {k.hint ? <p className="text-xs text-muted-foreground">{k.hint}</p> : null}
            </CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('dailyChart')}</CardTitle>
        </CardHeader>
        <CardContent>
          {r.daily.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('notStarted')}</p>
          ) : (
            <ResultsChart data={r.daily} />
          )}
        </CardContent>
      </Card>
      <p className="text-sm text-muted-foreground">
        {b.priceMillimes === 0 ? t('paidFree') : t('paid', { amount: fmt.money(b.priceMillimes) })}
        {b.impressions > 0 && b.priceMillimes > 0 ? ` · ${t('costPerClick', { amount: b.clicks > 0 ? fmt.money(Math.round(b.priceMillimes / b.clicks)) : '—' })}` : ''}
      </p>
    </div>
  );
}
