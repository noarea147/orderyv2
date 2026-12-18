'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { addDaysToLocalDate, localDayBounds, toLocalDate } from '@ordery/shared';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  cn,
  ErrorState,
  FormField,
  Input,
  NativeSelect,
  Skeleton,
  Spinner,
  toast,
} from '@ordery/ui';
import { CalendarClock, CheckCircle2, Gift, Users } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useErrorMessage } from '@/components/dashboard/hooks';
import { useGrowthFormat, useStartPayment } from '@/components/growth/format';
import { api, isApiClientError } from '@/lib/api-client';
import type { PaymentDto } from '@ordery/shared';
import { PlacementPreview } from './placement-preview';
import {
  BOOST_DURATION_LIST,
  BOOST_TYPE_LIST,
  growthKeys,
  type BoostDuration,
  type BoostOptions,
  type BoostQuoteResult,
  type BoostType,
  type BoostView,
} from './types';

/** Boost buy flow: placement (with a sketch of where it shows), area, duration, start, live quote, pay. */
export function BuyBoost({ venueId, venueName }: { venueId: string; venueName: string }) {
  const t = useTranslations('growth.boosts');
  const td = useTranslations('dashboard.boosts');
  const tc = useTranslations('common');
  const fmt = useGrowthFormat();
  const errorMessage = useErrorMessage();
  const startPayment = useStartPayment();
  const queryClient = useQueryClient();
  const router = useRouter();

  const [type, setType] = useState<BoostType>('featured_home');
  const [scopeKind, setScopeKind] = useState<'neighborhood' | 'governorate'>('neighborhood');
  const [duration, setDuration] = useState<BoostDuration>(7);
  const [eventId, setEventId] = useState('');
  /** Local date (Africa/Tunis) of the start; '' = now. */
  const [startDate, setStartDate] = useState('');
  /** Exact start picked from "next available start" (overrides the date). */
  const [startOverride, setStartOverride] = useState<string | null>(null);

  const options = useQuery({
    queryKey: growthKeys.boostOptions(venueId),
    queryFn: () => api.get<BoostOptions>('/biz/boosts/options', { query: { venueId } }),
  });
  const venue = options.data?.venue;
  const today = toLocalDate(new Date());
  const effectiveScope = venue && !venue.neighborhood ? 'governorate' : scopeKind;
  const needsEvent = type === 'event_highlight';
  const startsAt = startOverride ?? (startDate && startDate > today ? localDayBounds(startDate).start.toISOString() : undefined);

  const request = venue
    ? {
        venueId,
        type,
        scope:
          effectiveScope === 'neighborhood'
            ? { kind: 'neighborhood' as const, governorate: venue.governorate, neighborhood: venue.neighborhood }
            : { kind: 'governorate' as const, governorate: venue.governorate },
        durationDays: duration,
        ...(startsAt ? { startsAt } : {}),
        ...(needsEvent ? { eventId } : {}),
      }
    : null;

  const quote = useQuery({
    queryKey: growthKeys.boostQuote(venueId, request),
    queryFn: () => api.post<BoostQuoteResult>('/biz/boosts/quote', request),
    enabled: !!request && (!needsEvent || !!eventId),
    placeholderData: keepPreviousData,
    retry: false,
  });

  const buy = useMutation({
    mutationFn: () => api.post<{ boost: BoostView; payment: PaymentDto | null }>('/biz/boosts', request),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: growthKeys.boosts(venueId) });
      await queryClient.invalidateQueries({ queryKey: growthKeys.boostOptions(venueId) });
      if (result.payment) {
        const redirected = await startPayment(result.payment.id, `/dashboard/boosts/${result.boost.id}`);
        if (redirected) return;
        toast.success(t('paymentStarted'));
        return;
      }
      toast.success(t('freeActivated'));
      router.push(`/dashboard/boosts/${result.boost.id}`);
    },
    onError: (error) => {
      if (isApiClientError(error) && error.code === 'BOOST_CAP_REACHED') {
        void queryClient.invalidateQueries({ queryKey: ['growth', venueId, 'boost-quote'] });
      }
      toast.error(errorMessage(error));
    },
  });

  if (options.isPending) return <Skeleton className="h-96 w-full" />;
  if (options.isError || !venue) {
    return (
      <ErrorState
        title={errorMessage(options.error)}
        action={
          <Button variant="outline" onClick={() => void options.refetch()}>
            {tc('retry')}
          </Button>
        }
      />
    );
  }

  const priceRow = options.data.prices.find((p) => p.type === type);
  const q = quote.data;
  const quoteError = quote.isError ? errorMessage(quote.error) : null;
  const maxDate = addDaysToLocalDate(today, 90);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{td('create')}</CardTitle>
        <CardDescription>{t('buyIntro', { venue: venueName })}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {options.data.freeMonthlyBoost.days > 0 ? (
          <p className={cn('flex items-center gap-2 rounded-lg p-3 text-sm', options.data.freeMonthlyBoost.available ? 'bg-success/10 text-success' : 'bg-muted text-muted-foreground')}>
            <Gift className="size-4 shrink-0" aria-hidden />
            {options.data.freeMonthlyBoost.available
              ? t('freeAvailable', { days: options.data.freeMonthlyBoost.days })
              : t('freeUsed')}
          </p>
        ) : null}

        <fieldset>
          <legend className="mb-2 text-sm font-medium">{t('stepPlacement')}</legend>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {BOOST_TYPE_LIST.map((value) => {
              const selected = value === type;
              const from = options.data.prices.find((p) => p.type === value)?.durations[0]?.neighborhoodMillimes;
              return (
                <label
                  key={value}
                  className={cn(
                    'flex cursor-pointer gap-3 rounded-xl border p-3 transition focus-within:ring-2 focus-within:ring-ring',
                    selected ? 'border-primary bg-primary/5' : 'hover:border-foreground/30',
                  )}
                >
                  <input type="radio" name="boost-type" value={value} checked={selected} onChange={() => { setType(value); setStartOverride(null); }} className="sr-only" />
                  <PlacementPreview type={value} active={selected} sponsoredLabel={t('sponsoredLabel')} />
                  <span className="min-w-0 space-y-1">
                    <span className="block font-medium">{td(`types.${value}`)}</span>
                    <span className="block text-xs text-muted-foreground">{td(`typeHints.${value}`)}</span>
                    <span className="block text-xs text-muted-foreground">{t(`typeWhy.${value}`)}</span>
                    {from !== undefined ? <span className="block text-xs font-medium">{t('fromPrice', { price: fmt.money(from) })}</span> : null}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        {needsEvent ? (
          <FormField label={t('event')} hint={options.data.events.length === 0 ? t('noEvents') : undefined}>
            <NativeSelect value={eventId} onChange={(e) => setEventId(e.target.value)} disabled={options.data.events.length === 0}>
              <option value="">{t('pickEvent')}</option>
              {options.data.events.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.title} — {e.recurring ? t('recurring') : fmt.dateTime(e.startsAt)}
                </option>
              ))}
            </NativeSelect>
          </FormField>
        ) : null}

        <div className="grid gap-6 lg:grid-cols-2">
          <fieldset>
            <legend className="mb-2 text-sm font-medium">{td('area')}</legend>
            <div className="space-y-2">
              {(['neighborhood', 'governorate'] as const).map((kind) => {
                const disabled = kind === 'neighborhood' && !venue.neighborhood;
                return (
                  <label key={kind} className={cn('flex items-center gap-3 rounded-lg border p-3', effectiveScope === kind && 'border-primary bg-primary/5', disabled && 'opacity-50')}>
                    <input type="radio" name="boost-scope" checked={effectiveScope === kind} disabled={disabled} onChange={() => { setScopeKind(kind); setStartOverride(null); }} className="size-4 accent-[hsl(var(--primary))]" />
                    <span className="text-sm">
                      {kind === 'neighborhood'
                        ? td('scopeNeighborhood', { name: venue.neighborhood || '—' })
                        : td('scopeGovernorate', { name: fmt.governorate(venue.governorate) })}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <div className="space-y-4">
            <fieldset>
              <legend className="mb-2 text-sm font-medium">{td('duration')}</legend>
              <div className="grid grid-cols-4 gap-2">
                {BOOST_DURATION_LIST.map((d) => {
                  const row = priceRow?.durations.find((x) => x.durationDays === d);
                  const price = row ? (effectiveScope === 'neighborhood' ? row.neighborhoodMillimes : row.governorateMillimes) : null;
                  return (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={duration === d}
                      onClick={() => setDuration(d)}
                      className={cn('rounded-lg border px-2 py-2 text-center text-sm transition', duration === d ? 'border-primary bg-primary/10 font-semibold' : 'hover:border-foreground/30')}
                    >
                      <span className="block">{tc('days', { count: d })}</span>
                      {price !== null ? <span className="block text-xs text-muted-foreground">{fmt.money(price)}</span> : null}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            <FormField label={td('startDate')} hint={t('startHint')}>
              <Input
                type="date"
                min={today}
                max={maxDate}
                value={startOverride ? toLocalDate(new Date(startOverride)) : startDate || today}
                onChange={(e) => {
                  setStartOverride(null);
                  setStartDate(e.target.value);
                }}
              />
            </FormField>
          </div>
        </div>

        <section aria-live="polite" className="rounded-xl border bg-muted/30 p-4">
          {needsEvent && !eventId ? (
            <p className="text-sm text-muted-foreground">{t('pickEventFirst')}</p>
          ) : quoteError ? (
            <p role="alert" className="text-sm text-destructive">{quoteError}</p>
          ) : !q ? (
            <Skeleton className="h-20 w-full" />
          ) : (
            <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-center">
              <div className="space-y-2 text-sm">
                <p className="flex flex-wrap items-baseline gap-2">
                  <span className="text-2xl font-bold">{q.priceMillimes === 0 ? tc('free') : fmt.money(q.priceMillimes)}</span>
                  {q.discountMillimes > 0 ? <span className="text-muted-foreground line-through">{fmt.money(q.basePriceMillimes)}</span> : null}
                  {q.freePerkApplied ? <Badge variant="success">{t('perkApplied')}</Badge> : null}
                  {quote.isFetching ? <Spinner className="size-4" /> : null}
                </p>
                <p className="flex items-center gap-2 text-muted-foreground">
                  <CalendarClock className="size-4" aria-hidden />
                  {t('window', { from: fmt.dateTime(q.startsAt), to: fmt.dateTime(q.endsAt) })}
                </p>
                <p className="flex items-center gap-2 text-muted-foreground">
                  <Users className="size-4" aria-hidden />
                  {q.reachBasis === 'none'
                    ? t('reachUnknown')
                    : td('estimatedReach', { low: fmt.number(q.estimatedReach.low), high: fmt.number(q.estimatedReach.high) })}
                </p>
                {q.available ? (
                  <p className="flex items-center gap-2 text-success">
                    <CheckCircle2 className="size-4" aria-hidden />
                    {t('slotsLeft', { left: Math.max(0, q.cap - q.concurrent), cap: q.cap })}
                  </p>
                ) : (
                  <div role="alert" className="space-y-2 rounded-lg bg-warning/15 p-3">
                    <p>{td('capFull', { date: fmt.dateTime(q.nextAvailableStart) })}</p>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setStartOverride(q.nextAvailableStart)}
                    >
                      {td('useNextDate', { date: fmt.date(q.nextAvailableStart) })}
                    </Button>
                  </div>
                )}
              </div>
              <Button size="lg" disabled={!q.available || buy.isPending || quote.isFetching} onClick={() => buy.mutate()}>
                {buy.isPending ? <Spinner className="size-4" /> : null}
                {q.priceMillimes === 0 ? td('freeMonthly') : td('pay', { amount: fmt.money(q.priceMillimes) })}
              </Button>
            </div>
          )}
        </section>
        <p className="text-xs text-muted-foreground">{t('payNote')}</p>
      </CardContent>
    </Card>
  );
}
