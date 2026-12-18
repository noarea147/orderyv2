'use client';

import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { addDaysToLocalDate, localDayBounds, toLocalDate, type PaymentDto } from '@ordery/shared';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  ErrorState,
  FormField,
  Input,
  NativeSelect,
  Skeleton,
  Spinner,
  toast,
  type BadgeProps,
} from '@ordery/ui';
import { ImageIcon, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/dashboard/confirm-dialog';
import { useErrorMessage } from '@/components/dashboard/hooks';
import { ImageUpload } from '@/components/dashboard/image-upload';
import type { ImageVariants } from '@/components/dashboard/types';
import { useGrowthFormat, useStartPayment } from '@/components/growth/format';
import { api, isApiClientError } from '@/lib/api-client';
import { growthKeys, type BannerView, type BoostOptions } from './types';

const STATUS_VARIANT: Record<BannerView['displayStatus'], BadgeProps['variant']> = {
  pending_review: 'warning',
  approved: 'secondary',
  scheduled: 'secondary',
  live: 'success',
  active: 'success',
  rejected: 'destructive',
  ended: 'neutral',
  cancelled: 'neutral',
};

/** Sponsored banner campaigns: submit (image, target, placement, area, dates) → review → pay → live. */
export function BannersPanel({ venueId, venueName, canSubmit }: { venueId: string; venueName: string; canSubmit: boolean }) {
  const t = useTranslations('growth.banners');
  const td = useTranslations('dashboard.boosts');
  const tc = useTranslations('common');
  const fmt = useGrowthFormat();
  const errorMessage = useErrorMessage();
  const startPayment = useStartPayment();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [cancelling, setCancelling] = useState<BannerView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const banners = useQuery({
    queryKey: growthKeys.banners(venueId),
    queryFn: () => api.get<{ items: BannerView[] }>('/biz/banners', { query: { venueId } }),
  });

  async function pay(banner: BannerView) {
    setBusy(banner.id);
    try {
      const payment = await api.post<PaymentDto>(`/biz/banners/${banner.id}/pay`, {});
      if (!(await startPayment(payment.id, '/dashboard/boosts?tab=banners'))) toast.success(t('paymentStarted'));
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function cancel(banner: BannerView) {
    setBusy(banner.id);
    try {
      await api.post(`/biz/banners/${banner.id}/cancel`, {});
      toast.success(t('cancelled'));
      setCancelling(null);
      await queryClient.invalidateQueries({ queryKey: growthKeys.banners(venueId) });
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
        <div>
          <CardTitle>{td('banners')}</CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">{t('intro')}</p>
        </div>
        {canSubmit ? (
          <Button onClick={() => setOpen(true)}>
            <Plus className="size-4" aria-hidden />
            {td('bannerCreate')}
          </Button>
        ) : null}
      </CardHeader>
      <CardContent>
        {banners.isPending ? (
          <Skeleton className="h-32 w-full" />
        ) : banners.isError ? (
          <ErrorState
            title={errorMessage(banners.error)}
            action={
              <Button variant="outline" onClick={() => void banners.refetch()}>
                {tc('retry')}
              </Button>
            }
          />
        ) : banners.data.items.length === 0 ? (
          <EmptyState icon={<ImageIcon className="size-8" aria-hidden />} title={t('empty')} description={t('emptyHint')} />
        ) : (
          <ul className="divide-y">
            {banners.data.items.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-4 py-4">
                {b.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={b.image.thumb} alt="" className="h-14 w-40 rounded-md object-cover" />
                ) : null}
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {td(`placements.${b.placement}`)}
                    <Badge variant={STATUS_VARIANT[b.displayStatus]}>{t(`status.${b.displayStatus}`)}</Badge>
                    <Badge variant="sponsored">{tc('sponsored')}</Badge>
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {b.scope.kind === 'neighborhood' && b.scope.neighborhood ? b.scope.neighborhood : fmt.governorate(b.scope.governorate)} ·{' '}
                    {fmt.date(b.startsAt)} → {fmt.date(b.endsAt)} · {fmt.money(b.priceMillimes)}
                  </p>
                  {b.rejectionReason ? <p className="text-sm text-destructive">{t('rejectedBecause', { reason: b.rejectionReason })}</p> : null}
                  {b.displayStatus === 'live' || b.displayStatus === 'ended' ? (
                    <p className="text-sm">
                      {t('counters', { impressions: fmt.number(b.impressions), clicks: fmt.number(b.clicks), ctr: fmt.percent(b.ctrPercent) })}
                    </p>
                  ) : null}
                </div>
                {canSubmit ? (
                  <div className="flex flex-wrap gap-2">
                    {b.status === 'approved' ? (
                      <Button size="sm" disabled={busy === b.id} onClick={() => void pay(b)}>
                        {td('pay', { amount: fmt.money(b.priceMillimes) })}
                      </Button>
                    ) : null}
                    {b.status === 'pending_review' || b.status === 'approved' ? (
                      <Button size="sm" variant="ghost" disabled={busy === b.id} onClick={() => setCancelling(b)}>
                        {tc('cancel')}
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      {open ? (
        <BannerDialog
          venueId={venueId}
          venueName={venueName}
          onClose={() => setOpen(false)}
          onCreated={async () => {
            setOpen(false);
            toast.success(t('submitted'));
            await queryClient.invalidateQueries({ queryKey: growthKeys.banners(venueId) });
          }}
        />
      ) : null}
      <ConfirmDialog
        open={!!cancelling}
        onOpenChange={(value) => !value && setCancelling(null)}
        title={t('cancelTitle')}
        confirmLabel={t('cancelConfirm')}
        loading={!!cancelling && busy === cancelling.id}
        onConfirm={() => cancelling && void cancel(cancelling)}
      />
    </Card>
  );
}

function BannerDialog({
  venueId,
  venueName,
  onClose,
  onCreated,
}: {
  venueId: string;
  venueName: string;
  onClose: () => void;
  onCreated: () => Promise<void>;
}) {
  const t = useTranslations('growth.banners');
  const td = useTranslations('dashboard.boosts');
  const tc = useTranslations('common');
  const fmt = useGrowthFormat();
  const errorMessage = useErrorMessage();
  const today = toLocalDate(new Date());
  const [image, setImage] = useState<ImageVariants | null>(null);
  const [placement, setPlacement] = useState<'home_top' | 'search_inline'>('home_top');
  const [scopeKind, setScopeKind] = useState<'neighborhood' | 'governorate'>('neighborhood');
  const [target, setTarget] = useState<'venue' | 'url'>('venue');
  const [targetUrl, setTargetUrl] = useState('');
  const [from, setFrom] = useState(addDaysToLocalDate(today, 1));
  const [to, setTo] = useState(addDaysToLocalDate(today, 8));
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const options = useQuery({
    queryKey: growthKeys.boostOptions(venueId),
    queryFn: () => api.get<BoostOptions>('/biz/boosts/options', { query: { venueId } }),
  });
  const venue = options.data?.venue;
  const kind = venue && !venue.neighborhood ? 'governorate' : scopeKind;
  const validDates = from >= today && to > from;
  const startsAt = validDates ? localDayBounds(from).start.toISOString() : null;
  const endsAt = validDates ? localDayBounds(to).start.toISOString() : null;

  const quote = useQuery({
    queryKey: growthKeys.bannerQuote({ placement, kind, startsAt, endsAt }),
    queryFn: () =>
      api.post<{ days: number; perDayMillimes: number; priceMillimes: number }>('/biz/banners/quote', {
        placement,
        scopeKind: kind,
        startsAt,
        endsAt,
      }),
    enabled: !!startsAt && !!endsAt,
    placeholderData: keepPreviousData,
  });

  async function submit() {
    const next: Record<string, string> = {};
    if (!image) next.image = t('imageRequired');
    if (target === 'url' && !/^https?:\/\/\S+\.\S+/.test(targetUrl.trim())) next.targetUrl = t('urlInvalid');
    if (!validDates) next.dates = t('datesInvalid');
    setErrors(next);
    if (Object.keys(next).length > 0 || !venue || !image) return;
    setSaving(true);
    try {
      await api.post('/biz/banners', {
        venueId,
        image,
        ...(target === 'url' ? { targetUrl: targetUrl.trim() } : { targetVenueId: venueId }),
        placement,
        scope:
          kind === 'neighborhood'
            ? { kind, governorate: venue.governorate, neighborhood: venue.neighborhood }
            : { kind, governorate: venue.governorate },
        startsAt,
        endsAt,
      });
      await onCreated();
    } catch (error) {
      if (isApiClientError(error)) {
        const fields = error.fieldErrors;
        if (Object.keys(fields).length > 0) setErrors(fields);
      }
      toast.error(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(value) => !value && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{td('bannerCreate')}</DialogTitle>
          <DialogDescription>{t('dialogIntro')}</DialogDescription>
        </DialogHeader>
        {!venue ? (
          <Skeleton className="h-64 w-full" />
        ) : (
          <div className="space-y-4">
            <ImageUpload value={image} onChange={setImage} kind="banner" label={td('bannerImage')} hint={t('imageHint')} aspect="aspect-[3/1]" />
            {errors.image ? <p className="text-sm text-destructive">{errors.image}</p> : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label={td('bannerPlacement')}>
                <NativeSelect value={placement} onChange={(e) => setPlacement(e.target.value === 'search_inline' ? 'search_inline' : 'home_top')}>
                  <option value="home_top">{td('placements.home_top')}</option>
                  <option value="search_inline">{td('placements.search_inline')}</option>
                </NativeSelect>
              </FormField>
              <FormField label={td('area')}>
                <NativeSelect value={kind} onChange={(e) => setScopeKind(e.target.value === 'governorate' ? 'governorate' : 'neighborhood')}>
                  {venue.neighborhood ? <option value="neighborhood">{td('scopeNeighborhood', { name: venue.neighborhood })}</option> : null}
                  <option value="governorate">{td('scopeGovernorate', { name: fmt.governorate(venue.governorate) })}</option>
                </NativeSelect>
              </FormField>
              <FormField label={td('bannerTarget')}>
                <NativeSelect value={target} onChange={(e) => setTarget(e.target.value === 'url' ? 'url' : 'venue')}>
                  <option value="venue">{t('targetVenue', { venue: venueName })}</option>
                  <option value="url">{t('targetUrl')}</option>
                </NativeSelect>
              </FormField>
              {target === 'url' ? (
                <FormField label={t('url')} error={errors.targetUrl}>
                  <Input type="url" inputMode="url" placeholder="https://" value={targetUrl} onChange={(e) => setTargetUrl(e.target.value)} />
                </FormField>
              ) : (
                <div />
              )}
              <FormField label={t('from')} error={errors.dates ?? errors.startsAt}>
                <Input type="date" min={today} value={from} onChange={(e) => setFrom(e.target.value)} />
              </FormField>
              <FormField label={t('to')} error={errors.endsAt}>
                <Input type="date" min={from} max={addDaysToLocalDate(from, 60)} value={to} onChange={(e) => setTo(e.target.value)} />
              </FormField>
            </div>
            <p aria-live="polite" className="rounded-lg bg-muted/40 p-3 text-sm">
              {quote.data
                ? t('quote', { price: fmt.money(quote.data.priceMillimes), days: quote.data.days, perDay: fmt.money(quote.data.perDayMillimes) })
                : quote.isFetching
                  ? tc('loading')
                  : t('datesInvalid')}
            </p>
            <p className="text-xs text-muted-foreground">{t('reviewNote')}</p>
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            {tc('cancel')}
          </Button>
          <Button disabled={saving || !venue} onClick={() => void submit()}>
            {saving ? <Spinner className="size-4" /> : null}
            {t('submit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
