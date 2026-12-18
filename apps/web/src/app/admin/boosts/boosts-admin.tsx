'use client';

import { BANNER_STATUSES, BOOST_TYPES, currencySymbol, type BannerStatus } from '@ordery/shared';
import {
  Badge,
  Button,
  Card,
  CardContent,
  Checkbox,
  EmptyState,
  ErrorState,
  FormField,
  Input,
  MoneyInput,
  NativeSelect,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
} from '@ordery/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ImageIcon, Rocket } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useGrowthFormat } from '@/components/growth/format';
import { api } from '@/lib/api-client';
import type { AdminBoostRow, CapUsageRow } from '@/server/admin/boosts';
import type { BannerView } from '@/server/boosts/banners';
import { ConfirmDialog, useDebounced, useErrorToast } from '../_components/shared';

export function BoostsAdmin({ initialTab }: { initialTab: 'banners' | 'boosts' | 'caps' }) {
  const t = useTranslations('admin');
  const [tab, setTab] = useState(initialTab);
  return (
    <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
      <TabsList>
        <TabsTrigger value="banners">{t('boosts.tabBanners')}</TabsTrigger>
        <TabsTrigger value="boosts">{t('boosts.tabBoosts')}</TabsTrigger>
        <TabsTrigger value="caps">{t('boosts.tabCaps')}</TabsTrigger>
      </TabsList>
      <TabsContent value="banners" className="pt-4">
        <BannersPanel />
      </TabsContent>
      <TabsContent value="boosts" className="pt-4">
        <BoostsPanel />
      </TabsContent>
      <TabsContent value="caps" className="pt-4">
        <CapsPanel />
      </TabsContent>
    </Tabs>
  );
}

// ── Banners ──────────────────────────────────────────────────────────────────

function BannersPanel() {
  const t = useTranslations('admin');
  const tc = useTranslations('common');
  const fmt = useGrowthFormat();
  const qc = useQueryClient();
  const onError = useErrorToast();
  const [status, setStatus] = useState<BannerStatus>('pending_review');
  const [approving, setApproving] = useState<BannerView | null>(null);
  const [price, setPrice] = useState<number | null>(null);
  const [rejecting, setRejecting] = useState<BannerView | null>(null);
  const [cancelling, setCancelling] = useState<BannerView | null>(null);
  const [refund, setRefund] = useState(true);

  const list = useQuery({
    queryKey: ['admin', 'banners', status],
    queryFn: () => api.get<{ items: BannerView[]; counts: Record<string, number> }>('/admin/banners', { query: { status } }),
  });
  const done = (message: string) => {
    toast.success(message);
    setApproving(null);
    setRejecting(null);
    setCancelling(null);
    void qc.invalidateQueries({ queryKey: ['admin', 'banners'] });
  };
  const review = useMutation({
    mutationFn: (input: { id: string; decision: 'approve' | 'reject'; reason?: string; priceMillimes?: number }) =>
      api.post<BannerView>(`/admin/banners/${input.id}/review`, {
        decision: input.decision,
        reason: input.reason ?? null,
        ...(input.priceMillimes !== undefined ? { priceMillimes: input.priceMillimes } : {}),
      }),
    onSuccess: (b, input) => done(input.decision === 'approve' ? (b.status === 'active' ? t('boosts.bannerLive') : t('boosts.bannerApproved')) : t('boosts.bannerRejected')),
    onError,
  });
  const cancel = useMutation({
    mutationFn: (input: { id: string; refund: boolean; reason?: string }) =>
      api.post(`/admin/banners/${input.id}/cancel`, { refund: input.refund, reason: input.reason || null }),
    onSuccess: () => done(t('boosts.bannerCancelled')),
    onError,
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label={t('boosts.bannerStatus')}>
        {BANNER_STATUSES.map((s) => (
          <Button key={s} role="tab" aria-selected={status === s} size="sm" variant={status === s ? 'primary' : 'outline'} onClick={() => setStatus(s)}>
            {t(`boosts.bannerStatuses.${s}`)}
            <Badge variant="neutral" className="ltr-nums">
              {list.data?.counts[s] ?? 0}
            </Badge>
          </Button>
        ))}
      </div>
      {list.isPending ? (
        <Skeleton className="h-48 w-full" />
      ) : list.isError ? (
        <ErrorState title={t('loadError')} action={<Button onClick={() => void list.refetch()}>{tc('retry')}</Button>} />
      ) : list.data.items.length === 0 ? (
        <EmptyState icon={<ImageIcon aria-hidden="true" />} title={t('boosts.noBanners')} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {list.data.items.map((b) => (
            <Card key={b.id}>
              <CardContent className="space-y-3 pt-5">
                {b.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={b.image.card} alt={b.title ?? ''} className="aspect-[3/1] w-full rounded-lg object-cover" />
                ) : null}
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="sponsored">{tc('sponsored')}</Badge>
                  <Badge variant="outline">{t(`boosts.placements.${b.placement}`)}</Badge>
                  <Badge variant="neutral">{t(`boosts.bannerStatuses.${b.status}`)}</Badge>
                </div>
                <p className="font-semibold">{b.title ?? b.venueName ?? t('boosts.adminPromo')}</p>
                <dl className="grid grid-cols-2 gap-2 text-sm">
                  <div>
                    <dt className="text-xs text-muted-foreground">{t('boosts.venue')}</dt>
                    <dd>{b.venueId ? <Link href={`/admin/venues/${b.venueId}`} className="hover:underline">{b.venueName}</Link> : '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">{t('boosts.area')}</dt>
                    <dd>{b.scope.neighborhood ?? fmt.governorate(b.scope.governorate)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">{t('boosts.dates')}</dt>
                    <dd className="ltr-nums">
                      {fmt.date(b.startsAt)} → {fmt.date(b.endsAt)} ({tc('days', { count: b.days })})
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">{t('boosts.target')}</dt>
                    <dd className="truncate ltr-nums">{b.targetUrl ?? (b.targetVenueSlug ? `/v/${b.targetVenueSlug}` : '—')}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">{tc('price')}</dt>
                    <dd className="ltr-nums font-semibold">{fmt.money(b.priceMillimes)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">{t('boosts.performance')}</dt>
                    <dd className="ltr-nums">
                      {fmt.number(b.impressions)} / {fmt.number(b.clicks)} · {fmt.percent(b.ctrPercent)}
                    </dd>
                  </div>
                </dl>
                {b.rejectionReason ? <p className="text-sm text-destructive">{b.rejectionReason}</p> : null}
                <div className="flex flex-wrap gap-2">
                  {b.status === 'pending_review' ? (
                    <>
                      <Button
                        size="sm"
                        onClick={() => {
                          setPrice(b.priceMillimes);
                          setApproving(b);
                        }}
                      >
                        {t('boosts.approveBanner')}
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setRejecting(b)}>
                        {t('boosts.rejectBanner')}
                      </Button>
                    </>
                  ) : null}
                  {['pending_review', 'approved', 'active'].includes(b.status) && b.displayStatus !== 'ended' ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-destructive"
                      onClick={() => {
                        setRefund(b.status === 'active');
                        setCancelling(b);
                      }}
                    >
                      {t('boosts.cancelBanner')}
                    </Button>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={approving !== null}
        onOpenChange={(open) => !open && setApproving(null)}
        title={t('boosts.approveTitle')}
        description={t('boosts.approveHelp')}
        confirmLabel={t('boosts.approveBanner')}
        loading={review.isPending}
        onConfirm={() => approving && review.mutate({ id: approving.id, decision: 'approve', priceMillimes: price ?? 0 })}
      >
        <FormField label={t('boosts.finalPrice')} hint={t('boosts.finalPriceHint')}>
          <MoneyInput value={price} onValueChange={setPrice} suffix={currencySymbol(fmt.locale)} />
        </FormField>
      </ConfirmDialog>
      <ConfirmDialog
        open={rejecting !== null}
        onOpenChange={(open) => !open && setRejecting(null)}
        title={t('boosts.rejectTitle')}
        confirmLabel={t('boosts.rejectBanner')}
        destructive
        reason={{ label: t('moderation.reason'), required: true }}
        loading={review.isPending}
        onConfirm={(reason) => rejecting && review.mutate({ id: rejecting.id, decision: 'reject', reason })}
      />
      <ConfirmDialog
        open={cancelling !== null}
        onOpenChange={(open) => !open && setCancelling(null)}
        title={t('boosts.cancelBanner')}
        description={t('boosts.cancelBannerHelp')}
        confirmLabel={t('boosts.cancelBanner')}
        destructive
        reason={{ label: t('moderation.reason') }}
        loading={cancel.isPending}
        onConfirm={(reason) => cancelling && cancel.mutate({ id: cancelling.id, refund, reason })}
      >
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={refund} onCheckedChange={(v) => setRefund(v === true)} />
          {t('boosts.refundPaid')}
        </label>
      </ConfirmDialog>
    </div>
  );
}

// ── Boosts ───────────────────────────────────────────────────────────────────

const DISPLAY_STATUSES = ['live', 'scheduled', 'pending_payment', 'ended', 'cancelled'] as const;

function BoostsPanel() {
  const t = useTranslations('admin');
  const tc = useTranslations('common');
  const fmt = useGrowthFormat();
  const qc = useQueryClient();
  const onError = useErrorToast();
  const [status, setStatus] = useState<string>('live');
  const [type, setType] = useState('');
  const [q, setQ] = useState('');
  const [acting, setActing] = useState<{ boost: AdminBoostRow; action: 'cancel' | 'refund' } | null>(null);
  const search = useDebounced(q.trim());
  const list = useQuery({
    queryKey: ['admin', 'boosts', status, type, search],
    queryFn: () =>
      api.get<{ items: AdminBoostRow[]; caps: CapUsageRow[] }>('/admin/boosts', {
        query: { status: status || undefined, type: type || undefined, q: search || undefined },
      }),
  });
  const act = useMutation({
    mutationFn: (input: { id: string; action: 'cancel' | 'refund'; reason?: string }) =>
      api.post<{ refunds: { amountMillimes: number; mode: string }[] }>(`/admin/boosts/${input.id}`, { action: input.action, reason: input.reason || null }),
    onSuccess: (res, input) => {
      const refunded = res.refunds.reduce((s, r) => s + r.amountMillimes, 0);
      toast.success(input.action === 'refund' ? t('boosts.refunded', { amount: fmt.money(refunded) }) : t('boosts.cancelled'));
      setActing(null);
      void qc.invalidateQueries({ queryKey: ['admin', 'boosts'] });
    },
    onError,
  });

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <FormField label={tc('status')}>
          <NativeSelect value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">{tc('all')}</option>
            {DISPLAY_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`boosts.statuses.${s}`)}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField label={t('boosts.type')}>
          <NativeSelect value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">{tc('all')}</option>
            {BOOST_TYPES.map((ty) => (
              <option key={ty} value={ty}>
                {t(`boosts.types.${ty}`)}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField label={tc('search')}>
          <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('boosts.searchPlaceholder')} />
        </FormField>
      </div>
      {list.isPending ? (
        <Skeleton className="h-48 w-full" />
      ) : list.isError ? (
        <ErrorState title={t('loadError')} action={<Button onClick={() => void list.refetch()}>{tc('retry')}</Button>} />
      ) : list.data.items.length === 0 ? (
        <EmptyState icon={<Rocket aria-hidden="true" />} title={t('boosts.noBoosts')} />
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('boosts.venue')}</TableHead>
                <TableHead>{t('boosts.type')}</TableHead>
                <TableHead>{t('boosts.area')}</TableHead>
                <TableHead>{t('boosts.dates')}</TableHead>
                <TableHead className="text-end">{tc('price')}</TableHead>
                <TableHead className="text-end">{t('boosts.performance')}</TableHead>
                <TableHead className="text-end">{tc('actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.data.items.map((b) => (
                <TableRow key={b.id}>
                  <TableCell>
                    <Link href={`/admin/venues/${b.venue.id}`} className="font-semibold hover:underline">
                      {b.venue.name}
                    </Link>
                    <p className="text-xs text-muted-foreground">{b.businessName}</p>
                  </TableCell>
                  <TableCell className="text-sm">
                    {t(`boosts.types.${b.type}`)}
                    <p>
                      <Badge variant={b.displayStatus === 'live' ? 'success' : 'neutral'}>{t(`boosts.statuses.${b.displayStatus}`)}</Badge>
                    </p>
                  </TableCell>
                  <TableCell className="text-sm">{b.neighborhood ?? fmt.governorate(b.governorate)}</TableCell>
                  <TableCell className="ltr-nums text-xs">
                    {fmt.date(b.startsAt)} → {fmt.date(b.endsAt)}
                  </TableCell>
                  <TableCell className="ltr-nums text-end text-sm">
                    {b.freePlanPerk ? t('boosts.freePerk') : fmt.money(b.priceMillimes)}
                    {b.payment ? <p className="text-xs text-muted-foreground">{t(`boosts.paymentStatuses.${b.payment.status}`)}</p> : null}
                  </TableCell>
                  <TableCell className="ltr-nums text-end text-xs">
                    {fmt.number(b.impressions)} / {fmt.number(b.clicks)}
                    <p className="text-muted-foreground">{fmt.percent(b.ctrPercent)}</p>
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      {b.displayStatus !== 'ended' && b.displayStatus !== 'cancelled' ? (
                        <Button size="sm" variant="ghost" onClick={() => setActing({ boost: b, action: 'cancel' })}>
                          {t('boosts.cancel')}
                        </Button>
                      ) : null}
                      {b.payment?.status === 'paid' ? (
                        <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setActing({ boost: b, action: 'refund' })}>
                          {t('boosts.refund')}
                        </Button>
                      ) : null}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <ConfirmDialog
        open={acting !== null}
        onOpenChange={(open) => !open && setActing(null)}
        title={acting?.action === 'refund' ? t('boosts.refundTitle', { name: acting.boost.venue.name }) : t('boosts.cancelTitle', { name: acting?.boost.venue.name ?? '' })}
        description={acting?.action === 'refund' ? t('boosts.refundHelp', { amount: fmt.money(acting.boost.payment?.amountMillimes ?? 0) }) : t('boosts.cancelHelp')}
        confirmLabel={acting?.action === 'refund' ? t('boosts.refund') : t('boosts.cancel')}
        destructive
        reason={{ label: t('moderation.reason'), required: acting?.action === 'refund' }}
        loading={act.isPending}
        onConfirm={(reason) => acting && act.mutate({ id: acting.boost.id, action: acting.action, reason })}
      />
    </div>
  );
}

// ── Caps ─────────────────────────────────────────────────────────────────────

function CapsPanel() {
  const t = useTranslations('admin');
  const tc = useTranslations('common');
  const fmt = useGrowthFormat();
  const list = useQuery({
    queryKey: ['admin', 'boosts', 'caps'],
    queryFn: () => api.get<{ items: AdminBoostRow[]; caps: CapUsageRow[] }>('/admin/boosts', { query: { status: 'live', limit: 1 } }),
  });
  if (list.isPending) return <Skeleton className="h-48 w-full" />;
  if (list.isError) return <ErrorState title={t('loadError')} action={<Button onClick={() => void list.refetch()}>{tc('retry')}</Button>} />;
  if (list.data.caps.length === 0) return <EmptyState icon={<Rocket aria-hidden="true" />} title={t('boosts.noActiveAreas')} />;
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        {t('boosts.capsHelp')}{' '}
        <Link href="/admin/plans" className="font-semibold hover:underline">
          {t('nav.plans')}
        </Link>
      </p>
      <div className="overflow-x-auto rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('boosts.type')}</TableHead>
              <TableHead>{t('boosts.area')}</TableHead>
              <TableHead className="text-end">{t('boosts.statuses.live')}</TableHead>
              <TableHead className="text-end">{t('boosts.upcoming')}</TableHead>
              <TableHead className="w-48">{t('boosts.capUsageLabel')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.data.caps.map((c) => (
              <TableRow key={`${c.type}|${c.scopeKey}`}>
                <TableCell className="text-sm">{t(`boosts.types.${c.type}`)}</TableCell>
                <TableCell className="text-sm">
                  {c.neighborhood ?? fmt.governorate(c.governorate)}
                  <span className="ms-1 text-xs text-muted-foreground">({t(`boosts.scopes.${c.scopeKind === 'neighborhood' ? 'neighborhood' : 'governorate'}`)})</span>
                </TableCell>
                <TableCell className="ltr-nums text-end">{c.live}</TableCell>
                <TableCell className="ltr-nums text-end">{c.scheduled}</TableCell>
                <TableCell>
                  <div className="flex items-center gap-2">
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={c.live} aria-valuemin={0} aria-valuemax={c.cap} aria-label={t('boosts.capUsage', { used: c.live, cap: c.cap })}>
                      <div className={`h-full ${c.full ? 'bg-destructive' : 'bg-primary'}`} style={{ width: `${Math.min(100, (c.live / c.cap) * 100)}%` }} />
                    </div>
                    <span className="ltr-nums text-xs">{t('boosts.capUsage', { used: c.live, cap: c.cap })}</span>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
