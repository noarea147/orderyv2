'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Button, buttonVariants, Card, CardContent, CardHeader, CardTitle, cn, EmptyState, ErrorState, Skeleton, Spinner } from '@ordery/ui';
import { ArrowDownRight, ArrowUpRight, BarChart3, Download, Lock } from 'lucide-react';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import { useErrorMessage } from '@/components/dashboard/hooks';
import { deltaPercent, useGrowthFormat } from '@/components/growth/format';
import { API_BASE, api } from '@/lib/api-client';
import type { AnalyticsKpis, AnalyticsReport } from '@/server/analytics/report';

const TrafficChart = dynamic(() => import('./charts').then((m) => m.TrafficChart), { ssr: false, loading: () => <Skeleton className="h-72 w-full" /> });
const OrdersChart = dynamic(() => import('./charts').then((m) => m.OrdersChart), { ssr: false, loading: () => <Skeleton className="h-64 w-full" /> });
const HoursChart = dynamic(() => import('./charts').then((m) => m.HoursChart), { ssr: false, loading: () => <Skeleton className="h-56 w-full" /> });

const PERIODS = [7, 30, 90] as const;

type KpiKey = Exclude<keyof AnalyticsKpis, 'avgOrderMillimes' | 'periodRating' | 'itemViews' | 'newReviews' | 'newFollowers'>;

export function AnalyticsScreen({
  venueId,
  initialDays,
  planDays,
  csvExport,
  canUpgrade,
  ordering,
}: {
  venueId: string;
  initialDays: number;
  planDays: number;
  csvExport: boolean;
  canUpgrade: boolean;
  ordering: boolean;
}) {
  const t = useTranslations('growth.analytics');
  const ta = useTranslations('dashboard.analytics');
  const tc = useTranslations('common');
  const fmt = useGrowthFormat();
  const errorMessage = useErrorMessage();
  const router = useRouter();
  const pathname = usePathname();
  const [days, setDays] = useState(Math.min(initialDays, planDays));

  const report = useQuery({
    queryKey: ['growth', venueId, 'analytics', days],
    queryFn: () => api.get<AnalyticsReport>('/biz/analytics', { query: { venueId, days } }),
    placeholderData: keepPreviousData,
    refetchInterval: 5 * 60_000,
  });

  function pick(value: number) {
    setDays(value);
    router.replace(value === 7 ? pathname : `${pathname}?days=${value}`, { scroll: false });
  }

  const r = report.data;
  const kpi = (key: KpiKey, format: (n: number) => string = fmt.number) => ({
    key,
    value: r ? format(r.kpis[key]) : '',
    delta: r ? deltaPercent(r.kpis[key], r.previous[key]) : null,
  });
  const cards = r
    ? [
        { ...kpi('venueViews'), label: ta('venueViews') },
        { ...kpi('menuViews'), label: ta('menuViews') },
        { ...kpi('qrScans'), label: ta('qrScans') },
        { ...kpi('calls'), label: ta('calls') },
        { ...kpi('directions'), label: ta('directions') },
        { ...kpi('whatsapp'), label: ta('whatsapp') },
        ...(ordering || r.kpis.orders > 0 || r.previous.orders > 0
          ? [
              { ...kpi('orders'), label: ta('orders') },
              { ...kpi('revenueMillimes', fmt.money), label: ta('revenue'), hint: r.kpis.orders > 0 ? t('avgTicket', { amount: fmt.money(r.kpis.avgOrderMillimes) }) : undefined },
            ]
          : []),
        {
          key: 'rating',
          label: ta('avgRating'),
          value: r.kpis.reviewCount > 0 ? `${r.kpis.avgRating.toFixed(1)} ★` : '—',
          delta: null,
          hint: t('reviewsHint', { total: r.kpis.reviewCount, period: r.kpis.newReviews }),
        },
        {
          key: 'followers',
          label: ta('followers'),
          value: fmt.number(r.kpis.followers),
          delta: null,
          hint: t('newFollowers', { count: r.kpis.newFollowers }),
        },
        { ...kpi('boostImpressions'), label: ta('boostImpressions') },
        { ...kpi('boostClicks'), label: ta('boostClicks'), hint: `${ta('ctr')} ${fmt.percent(r.kpis.ctrPercent)}` },
      ]
    : [];
  const empty = r && r.kpis.venueViews + r.kpis.menuViews + r.kpis.qrScans + r.kpis.orders + r.kpis.boostImpressions === 0;
  const maxScans = r ? Math.max(1, ...r.scansByTable.map((s) => s.scans)) : 1;
  const sourcesTotal = r ? r.sources.app + r.sources.web + r.sources.qr : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label={t('periodLabel')} className="inline-flex rounded-xl border bg-card p-1">
          {PERIODS.map((p) => {
            const locked = p > planDays;
            return (
              <button
                key={p}
                type="button"
                aria-pressed={days === p}
                disabled={locked}
                title={locked ? ta('planLimit', { count: planDays }) : undefined}
                onClick={() => pick(p)}
                className={cn(
                  'inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-sm transition',
                  days === p ? 'bg-primary text-primary-foreground' : 'hover:bg-accent',
                  locked && 'cursor-not-allowed opacity-50 hover:bg-transparent',
                )}
              >
                {locked ? <Lock className="size-3" aria-hidden /> : null}
                {ta('period', { count: p })}
              </button>
            );
          })}
          {report.isFetching && r ? <Spinner className="ms-2 size-4 self-center" /> : null}
        </div>
        {csvExport ? (
          <a href={`${API_BASE}/biz/analytics/export?venueId=${encodeURIComponent(venueId)}&days=${days}`} className={buttonVariants({ variant: 'outline' })} download>
            <Download className="size-4" aria-hidden />
            {tc('exportCsv')}
          </a>
        ) : (
          <Link href="/dashboard/billing" className={buttonVariants({ variant: 'ghost' })} aria-disabled={!canUpgrade}>
            <Lock className="size-4" aria-hidden />
            {t('csvPremium')}
          </Link>
        )}
      </div>
      {planDays < 90 ? (
        <p className="rounded-lg bg-muted p-3 text-sm">
          {ta('planLimit', { count: planDays })}{' '}
          {canUpgrade ? (
            <Link href="/dashboard/billing" className="font-medium text-secondary underline-offset-4 hover:underline">
              {t('upgradeForMore')}
            </Link>
          ) : null}
        </p>
      ) : null}

      {report.isPending ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      ) : report.isError ? (
        <ErrorState
          title={errorMessage(report.error)}
          action={
            <Button variant="outline" onClick={() => void report.refetch()}>
              {tc('retry')}
            </Button>
          }
        />
      ) : r ? (
        <>
          <p className="text-sm text-muted-foreground">
            {t('range', { from: fmt.date(r.range.from), to: fmt.date(r.range.to), prevFrom: fmt.date(r.range.previousFrom) })}
          </p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {cards.map((c) => (
              <Card key={c.key}>
                <CardContent className="space-y-1 p-5">
                  <p className="text-sm text-muted-foreground">{c.label}</p>
                  <p className="text-2xl font-bold tabular-nums">{c.value}</p>
                  <Delta value={c.delta} />
                  {'hint' in c && c.hint ? <p className="text-xs text-muted-foreground">{c.hint}</p> : null}
                </CardContent>
              </Card>
            ))}
          </div>

          {empty ? (
            <EmptyState icon={<BarChart3 className="size-8" aria-hidden />} title={ta('noData')} description={t('noDataHint')} />
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('trafficChart')}</CardTitle>
            </CardHeader>
            <CardContent>
              <TrafficChart series={r.series} />
            </CardContent>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            {ordering || r.kpis.orders > 0 ? (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">{t('ordersChart')}</CardTitle>
                </CardHeader>
                <CardContent>
                  <OrdersChart series={r.series} />
                </CardContent>
              </Card>
            ) : null}
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t('hoursChart')}</CardTitle>
              </CardHeader>
              <CardContent>
                <HoursChart byHour={r.byHour} />
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{ta('scansByTable')}</CardTitle>
              </CardHeader>
              <CardContent>
                {r.scansByTable.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t('noScans')}</p>
                ) : (
                  <ul className="space-y-2">
                    {r.scansByTable.slice(0, 15).map((s) => (
                      <li key={s.tableId ?? 'venue'} className="space-y-1">
                        <div className="flex justify-between gap-2 text-sm">
                          <span>
                            {s.label}
                            {s.zone ? <span className="text-muted-foreground"> · {s.zone}</span> : null}
                          </span>
                          <span className="tabular-nums">{fmt.number(s.scans)}</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-muted">
                          <div className="h-full rounded-full bg-secondary" style={{ width: `${(s.scans / maxScans) * 100}%` }} />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
            <RankCard
              title={ta('topViewed')}
              empty={t('noItems')}
              rows={r.topViewedItems.map((i) => ({ id: i.itemId, name: i.name, value: t('views', { count: i.views }) }))}
            />
            <RankCard
              title={ta('topOrdered')}
              empty={t('noItems')}
              rows={r.topOrderedItems.map((i, idx) => ({ id: i.itemId ?? `n${idx}`, name: i.name, value: `${fmt.number(i.qty)} × · ${fmt.money(i.revenueMillimes)}` }))}
            />
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('sources')}</CardTitle>
            </CardHeader>
            <CardContent>
              {sourcesTotal === 0 ? (
                <p className="text-sm text-muted-foreground">{ta('noData')}</p>
              ) : (
                <div className="space-y-3">
                  <div className="flex h-3 overflow-hidden rounded-full" aria-hidden>
                    <div className="bg-primary" style={{ width: `${(r.sources.app / sourcesTotal) * 100}%` }} />
                    <div className="bg-secondary" style={{ width: `${(r.sources.web / sourcesTotal) * 100}%` }} />
                    <div className="bg-success" style={{ width: `${(r.sources.qr / sourcesTotal) * 100}%` }} />
                  </div>
                  <ul className="flex flex-wrap gap-4 text-sm">
                    {(['app', 'web', 'qr'] as const).map((s, i) => (
                      <li key={s} className="flex items-center gap-2">
                        <span className={cn('size-3 rounded-full', ['bg-primary', 'bg-secondary', 'bg-success'][i])} aria-hidden />
                        {t(`source.${s}`)}: {fmt.number(r.sources[s])} ({fmt.percent(Math.round((r.sources[s] / sourcesTotal) * 1000) / 10)})
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}

function Delta({ value }: { value: number | null }) {
  const t = useTranslations('growth.analytics');
  const fmt = useGrowthFormat();
  if (value === null) return <p className="text-xs text-muted-foreground">{t('noPrevious')}</p>;
  if (value === 0) return <p className="text-xs text-muted-foreground">{t('flat')}</p>;
  const up = value > 0;
  return (
    <p className={cn('flex items-center gap-1 text-xs font-medium', up ? 'text-success' : 'text-destructive')}>
      {up ? <ArrowUpRight className="size-3.5" aria-hidden /> : <ArrowDownRight className="size-3.5" aria-hidden />}
      {t('delta', { value: `${up ? '+' : ''}${fmt.percent(value)}` })}
    </p>
  );
}

function RankCard({ title, rows, empty }: { title: string; rows: { id: string; name: string; value: string }[]; empty: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">{empty}</p>
        ) : (
          <ol className="space-y-2 text-sm">
            {rows.map((row, i) => (
              <li key={row.id} className="flex items-baseline gap-2">
                <span className="w-5 shrink-0 text-muted-foreground tabular-nums">{i + 1}.</span>
                <span className="min-w-0 flex-1 truncate">{row.name}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">{row.value}</span>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
