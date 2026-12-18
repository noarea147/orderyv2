'use client';

import { TILE_CHARS, formatTND, totalTiles, type Locale, type PaymentDto } from '@ordery/shared';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  ErrorState,
  Skeleton,
  buttonVariants,
  cn,
  toast,
} from '@ordery/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  CheckCircle2,
  LayoutTemplate,
  Package,
  Printer,
} from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { useErrorMessage } from '@/components/dashboard/hooks';
import { api } from '@/lib/api-client';
import type { PhysicalMenuOrderDetail } from '@/server/physical-menu/detail';
import type { SwapGuideSlotView, SwapGuideView } from '@/server/physical-menu/swap';
import { dateLabel, money, orderRef } from './format';
import { physicalKeys } from './list';
import { ShippingPayForm } from './shipping-form';
import { Tile, TileStrip } from './tiles';

export interface SwapGuidePermissions {
  markSynced: boolean;
  refill: boolean;
  readOrder: boolean;
  reorder: boolean;
}

export function SwapGuideScreen({
  orderId,
  permissions,
}: {
  orderId: string;
  venueId: string;
  permissions: SwapGuidePermissions;
}) {
  const t = useTranslations('swapGuide');
  const tg = useTranslations('physicalMenu.guide');
  const tp = useTranslations('physicalMenu');
  const locale = useLocale() as Locale;
  const queryClient = useQueryClient();
  const errorMessage = useErrorMessage();
  const [done, setDone] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refillOpen, setRefillOpen] = useState(false);

  const guide = useQuery({
    queryKey: physicalKeys.guide(orderId),
    queryFn: () => api.get<SwapGuideView>(`/biz/physical-menu/${orderId}/swap-guide`, { query: { locale } }),
  });
  const order = useQuery({
    queryKey: physicalKeys.order(orderId),
    queryFn: () => api.get<PhysicalMenuOrderDetail>(`/biz/physical-menu/${orderId}`),
    enabled: permissions.readOrder,
  });

  const g = guide.data;
  const swappable = useMemo(() => (g?.slots ?? []).filter((s) => !s.error), [g]);
  const blocked = useMemo(() => (g?.slots ?? []).filter((s) => s.error), [g]);
  const selection = done.size > 0 ? swappable.filter((s) => done.has(s.slotId)) : swappable;

  async function confirmSynced() {
    setSaving(true);
    try {
      const res = await api.post<{ synced: number }>(
        `/biz/physical-menu/${orderId}/mark-synced`,
        done.size > 0 ? { slotIds: [...done] } : {},
        { query: { locale } },
      );
      toast.success(res.synced > 0 ? t('markedSynced') : tg('nothingSynced'));
      setDone(new Set());
      setConfirming(false);
      await queryClient.invalidateQueries({ queryKey: ['physical-menu'] });
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  if (guide.isPending) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-1/3" />
        <Skeleton className="h-48 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }
  if (guide.isError || !g) {
    return (
      <ErrorState
        title={errorMessage(guide.error)}
        action={
          <Button variant="outline" onClick={() => void guide.refetch()}>
            {tg('retry')}
          </Button>
        }
      />
    );
  }

  const inSync = g.slots.length === 0;
  const pdfUrl = `/api/v1/biz/physical-menu/${orderId}/swap-guide.pdf?locale=${locale}`;

  return (
    <div className="space-y-6">
      <Link
        href={permissions.readOrder ? `/dashboard/physical-menu/${orderId}` : '/dashboard/physical-menu'}
        className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), '-ms-2')}
      >
        <ArrowLeft aria-hidden className="rtl-flip" />
        {tg('back')}
      </Link>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="page-title">{t('title')}</h1>
          <p className="page-subtitle">
            {g.venueName} · <span className="ltr-nums">#{orderRef(g.orderId)}</span>
            {g.copies > 1 ? ` · ${tg('copies', { count: g.copies })}` : ''}
          </p>
        </div>
        <a href={pdfUrl} className={buttonVariants({ variant: 'outline' })}>
          <Printer aria-hidden />
          {t('printPdf')}
        </a>
      </header>

      {!g.tracked ? (
        <Card>
          <CardContent className="p-6 text-muted-foreground">{tg('notTracked')}</CardContent>
        </Card>
      ) : null}

      {g.tracked && inSync ? (
        <Card className="border-success">
          <CardContent className="flex flex-wrap items-center gap-4 p-6">
            <CheckCircle2 aria-hidden className="size-10 text-success" />
            <div>
              <p className="text-lg font-bold">{tg('allGood')}</p>
              <p className="text-muted-foreground">{t('noChange')}</p>
              {g.lastSyncedAt ? (
                <p className="text-sm text-muted-foreground">{tg('lastSynced', { date: dateLabel(g.lastSyncedAt, locale, true) })}</p>
              ) : null}
            </div>
          </CardContent>
        </Card>
      ) : null}

      {g.layoutChanged ? (
        <Card className="border-warning">
          <CardContent className="flex flex-wrap items-start gap-4 p-4">
            <LayoutTemplate aria-hidden className="size-6 shrink-0 text-warning-foreground" />
            <div className="flex-1 space-y-1 text-sm">
              <p className="font-bold">{tg('layoutTitle')}</p>
              {g.layoutAdded.length > 0 ? <p>{tg('layoutAdded', { items: g.layoutAdded.join(', ') })}</p> : null}
              {g.layoutRemoved.length > 0 ? <p>{tg('layoutRemoved', { items: g.layoutRemoved.join(', ') })}</p> : null}
              <p className="text-muted-foreground">{tg('layoutHint')}</p>
            </div>
            {permissions.reorder ? (
              <Link href="/dashboard/physical-menu/new" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                {t('reprint')}
              </Link>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {swappable.length > 0 ? (
        <>
          <section aria-labelledby="sg-slots" className="space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 id="sg-slots" className="text-lg font-bold">
                  {tg('slotsToUpdate', { count: swappable.length })}
                </h2>
                <p className="text-sm text-muted-foreground">{t('intro')}</p>
              </div>
              <Legend />
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              {swappable.map((slot) => (
                <SlotCard
                  key={slot.slotId}
                  slot={slot}
                  copies={g.copies}
                  selectable={permissions.markSynced}
                  checked={done.has(slot.slotId)}
                  onCheck={(on) =>
                    setDone((prev) => {
                      const next = new Set(prev);
                      if (on) next.add(slot.slotId);
                      else next.delete(slot.slotId);
                      return next;
                    })
                  }
                />
              ))}
            </div>
          </section>
          <Inventory guide={g} />
        </>
      ) : null}

      {blocked.length > 0 ? (
        <Card className="border-destructive">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle aria-hidden />
              {tg('reprintTitle')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">{tg('reprintBody')}</p>
            <ul className="space-y-2">
              {blocked.map((slot) => (
                <li key={slot.slotId} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
                  <span>
                    <Badge variant="neutral" className="ltr-nums me-2">
                      {t('slot', { index: slot.slotNumber })}
                    </Badge>
                    <span className="font-semibold">{slotTitle(slot)}</span>
                    <span className="block text-sm text-destructive">
                      {slot.error?.code === 'SHORT_FORMAT_PRECISION' ? t('shortPrecision') : t('slotTooSmall')}
                    </span>
                  </span>
                  <span className="ltr-nums flex items-center gap-2">
                    <TileStrip tiles={slot.currentTiles} size="sm" tone={() => 'muted'} blankLabel={t('blank')} />
                    → <strong>{formatTND(slot.newMillimes, locale)}</strong>
                  </span>
                </li>
              ))}
            </ul>
            {permissions.reorder ? (
              <Link href="/dashboard/physical-menu/new" className={buttonVariants({ variant: 'outline' })}>
                {t('reprint')}
              </Link>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {g.tracked && (g.needsRefill || g.pendingRefill) ? (
        <Card className={cn(g.needsRefill && !g.pendingRefill && 'border-warning')}>
          <CardContent className="flex flex-wrap items-center gap-4 p-4">
            <Package aria-hidden className="size-8 text-primary" />
            <div className="flex-1 space-y-1">
              <p className="font-bold">{tg('refillTitle')}</p>
              {g.pendingRefill ? (
                <p className="text-sm">
                  {tg('refillPending', { status: tp(`statuses.${g.pendingRefill.status}` as 'statuses.paid') })}{' '}
                  {permissions.readOrder ? (
                    <Link className="underline" href={`/dashboard/physical-menu/${g.pendingRefill.id}`}>
                      #{orderRef(g.pendingRefill.id)}
                    </Link>
                  ) : null}
                </p>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {tg('refillBody', {
                    tiles: totalTiles(g.suggestedRefill),
                    price: g.refillQuote ? money(g.refillQuote.totalMillimes, locale) : '—',
                  })}
                </p>
              )}
            </div>
            {permissions.refill && g.needsRefill && !g.pendingRefill && g.refillQuote ? (
              <Button onClick={() => setRefillOpen(true)}>{t('orderRefill')}</Button>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {permissions.markSynced && swappable.length > 0 ? (
        <div className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 shadow-lg">
          <p className="text-sm">
            {done.size > 0 ? tg('selectedCount', { count: done.size, total: swappable.length }) : tg('allSelected', { count: swappable.length })}
          </p>
          <Button size="lg" onClick={() => setConfirming(true)}>
            <CheckCircle2 aria-hidden />
            {t('markSynced')}
          </Button>
        </div>
      ) : null}

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{tg('confirmTitle')}</DialogTitle>
            <DialogDescription>{tg('confirmBody', { count: selection.length })}</DialogDescription>
          </DialogHeader>
          <ul className="max-h-60 space-y-1 overflow-y-auto text-sm">
            {selection.map((s) => (
              <li key={s.slotId} className="flex justify-between gap-2">
                <span>
                  <span className="ltr-nums text-muted-foreground">{t('slot', { index: s.slotNumber })} · </span>
                  {slotTitle(s)}
                </span>
                <span className="ltr-nums font-semibold">{formatTND(s.newMillimes, locale)}</span>
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              {tg('cancel')}
            </Button>
            <Button loading={saving} onClick={() => void confirmSynced()}>
              {tg('confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={refillOpen} onOpenChange={setRefillOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t('orderRefill')}</DialogTitle>
            <DialogDescription>
              {tg('refillBody', {
                tiles: totalTiles(g.suggestedRefill),
                price: g.refillQuote ? money(g.refillQuote.totalMillimes, locale) : '—',
              })}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap gap-2" aria-label={tg('refillContents')}>
            {TILE_CHARS.filter((c) => g.suggestedRefill[c] > 0).map((c) => (
              <span key={c} className="ltr-nums flex items-center gap-1 text-sm font-semibold">
                <Tile value={c} className="h-7 w-5 text-sm" />× {g.suggestedRefill[c]}
              </span>
            ))}
          </div>
          {g.refillQuote ? (
            <ShippingPayForm
              order={{
                id: orderId,
                priceMillimes: g.refillQuote.totalMillimes,
                shippingAddress: order.data?.shippingAddress ?? null,
              }}
              endpoint={`/biz/physical-menu/${orderId}/refill-kit`}
              submitLabel={(amount) => tg('refillCta', { price: amount })}
              onPaid={async (payment: PaymentDto, method) => {
                if (method === 'konnect') {
                  const init = await api.post<PaymentDto>(`/payments/${payment.id}/init`, {
                    returnUrl: `/dashboard/physical-menu/${payment.refId}`,
                  });
                  if (init.paymentUrl) {
                    window.location.assign(init.paymentUrl);
                    return;
                  }
                }
                toast.success(t('refillOrdered'));
                setRefillOpen(false);
                await queryClient.invalidateQueries({ queryKey: ['physical-menu'] });
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );

}

function slotTitle(slot: SwapGuideSlotView): string {
  return slot.variantName ? `${slot.itemName} — ${slot.variantName}` : slot.itemName;
}

function Legend() {
  const tg = useTranslations('physicalMenu.guide');
  return (
    <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
      <span className="flex items-center gap-1">
        <span className="inline-block h-4 w-3 rounded-sm border-2 border-dashed border-destructive bg-destructive/10" />
        {tg('remove')}
      </span>
      <span className="flex items-center gap-1">
        <span className="inline-block h-4 w-3 rounded-sm border-2 border-success bg-success" />
        {tg('add')}
      </span>
    </div>
  );
}

function SlotCard({
  slot,
  copies,
  selectable,
  checked,
  onCheck,
}: {
  slot: SwapGuideSlotView;
  copies: number;
  selectable: boolean;
  checked: boolean;
  onCheck: (on: boolean) => void;
}) {
  const t = useTranslations('swapGuide');
  const tg = useTranslations('physicalMenu.guide');
  const locale = useLocale() as Locale;
  const changed = new Set(slot.swaps.map((s) => s.position));
  const label = (ch: string) => (ch === '_' ? t('blank') : ch);
  return (
    <Card className={cn('transition', checked && 'border-success bg-success/5')}>
      <CardContent className="space-y-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <Badge variant="neutral" className="ltr-nums">
              {t('slot', { index: slot.slotNumber })}
            </Badge>
            <p className="mt-1 truncate font-bold">{slotTitle(slot)}</p>
            <p className="ltr-nums text-sm text-muted-foreground">
              {formatTND(slot.oldMillimes, locale)} → <strong className="text-foreground">{formatTND(slot.newMillimes, locale)}</strong>
              {slot.lastChangedAt ? ` · ${tg('changedOn', { date: dateLabel(slot.lastChangedAt, locale) })}` : ''}
            </p>
          </div>
          {selectable ? (
            <label className="tap-target flex shrink-0 cursor-pointer items-center gap-2 text-sm">
              <Checkbox checked={checked} onCheckedChange={(v) => onCheck(v === true)} />
              <span className="sr-only">{tg('selectSlot', { number: slot.slotNumber })}</span>
              <span aria-hidden>{tg('doneShort')}</span>
            </label>
          ) : null}
        </div>
        <div className="flex flex-col items-center gap-1 rounded-lg bg-muted/50 py-3">
          <span className="text-xs text-muted-foreground">{t('oldTiles')}</span>
          <TileStrip
            tiles={slot.currentTiles}
            tone={(p) => (changed.has(p) ? 'remove' : 'muted')}
            blankLabel={t('blank')}
            label={`${t('oldTiles')}: ${slot.currentTiles.replaceAll('_', ' ')}`}
          />
          <ArrowDown aria-hidden className="text-muted-foreground" />
          <TileStrip
            tiles={slot.newTiles ?? ''}
            tone={(p) => (changed.has(p) ? 'add' : 'muted')}
            blankLabel={t('blank')}
            label={`${t('newTiles')}: ${(slot.newTiles ?? '').replaceAll('_', ' ')}`}
          />
          <span className="text-xs text-muted-foreground">{t('newTiles')}</span>
        </div>
        <ol className="space-y-1 text-sm">
          {slot.swaps.map((s) => (
            <li key={s.position} className="flex items-center gap-2">
              <Tile value={s.remove} className="h-6 w-5 border-dashed border-destructive bg-destructive/10 text-sm text-destructive" />
              <span className="ltr-nums">{t('swapTile', { position: s.position, remove: label(s.remove), add: label(s.add) })}</span>
            </li>
          ))}
        </ol>
        {copies > 1 ? <p className="text-xs text-muted-foreground">{tg('copiesNote', { count: copies })}</p> : null}
      </CardContent>
    </Card>
  );
}

function Inventory({ guide }: { guide: SwapGuideView }) {
  const t = useTranslations('swapGuide');
  const tg = useTranslations('physicalMenu.guide');
  const tk = useTranslations('physicalMenu');
  const rows = TILE_CHARS.filter(
    (c) => guide.tilesNeeded[c] > 0 || guide.tilesReleased[c] > 0 || guide.shortfall[c] > 0,
  );
  if (rows.length === 0) return null;
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{tg('spareKit')}</CardTitle>
        <p className="text-sm text-muted-foreground">{tg('inventoryHint')}</p>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <table className="w-full min-w-96 text-sm">
          <caption className="sr-only">{tg('spareKit')}</caption>
          <thead>
            <tr className="text-muted-foreground">
              <th scope="row" className="py-1 text-start font-medium">
                {tk('wizard.kitTile')}
              </th>
              {rows.map((c) => (
                <th key={c} scope="col" className="px-1 py-1">
                  <Tile value={c} className="h-7 w-5 text-sm" />
                  <span className="sr-only">{c === '_' ? t('blank') : c}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="ltr-nums text-center">
            {(
              [
                ['have', guide.spareInventory],
                ['putOn', guide.tilesNeeded],
                ['takeOff', guide.tilesReleased],
                ['afterSwap', guide.remainingSpares],
              ] as const
            ).map(([key, counts]) => (
              <tr key={key} className={cn('border-t', key === 'afterSwap' && 'font-bold')}>
                <th scope="row" className="py-1 text-start font-medium">
                  {tg(key)}
                </th>
                {rows.map((c) => (
                  <td key={c} className={cn('px-1 py-1', key === 'afterSwap' && guide.shortfall[c] > 0 && 'text-destructive')}>
                    {key === 'afterSwap' && guide.shortfall[c] > 0 ? `−${guide.shortfall[c]}` : counts[c]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {guide.needsRefill ? (
          <ul className="mt-3 space-y-1 text-sm text-destructive">
            {TILE_CHARS.filter((c) => guide.shortfall[c] > 0).map((c) => (
              <li key={c}>{t('notEnough', { count: guide.shortfall[c], digit: c === '_' ? t('blank') : c })}</li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-success">{tg('enoughTiles')}</p>
        )}
      </CardContent>
    </Card>
  );
}
