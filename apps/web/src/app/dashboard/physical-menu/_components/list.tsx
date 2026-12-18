'use client';

import type { Locale } from '@ordery/shared';
import {
  Badge,
  Button,
  Card,
  CardContent,
  EmptyState,
  ErrorState,
  Skeleton,
  buttonVariants,
  cn,
} from '@ordery/ui';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeftRight, FileText, Package, Plus } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { api } from '@/lib/api-client';
import type { PhysicalMenuOrderView } from '@/server/physical-menu/orders';
import { dateLabel, money, orderRef } from './format';
import { StatusBadge, SyncBadge } from './status';
import { TileStrip } from './tiles';

export const physicalKeys = {
  list: (venueId: string) => ['physical-menu', venueId, 'list'] as const,
  order: (id: string) => ['physical-menu', 'order', id] as const,
  guide: (id: string) => ['physical-menu', 'guide', id] as const,
  templates: ['physical-menu', 'templates'] as const,
};

function Hero({ canOrder }: { canOrder: boolean }) {
  const t = useTranslations('physicalMenu.ui');
  return (
    <Card className="overflow-hidden">
      <CardContent className="grid gap-6 p-6 md:grid-cols-[1fr_auto] md:items-center">
        <div className="space-y-3">
          <h2 className="text-xl font-extrabold">{t('heroTitle')}</h2>
          <p className="text-muted-foreground">{t('heroBody')}</p>
          <ol className="grid gap-2 text-sm sm:grid-cols-3">
            {[t('howStep1'), t('howStep2'), t('howStep3')].map((step, i) => (
              <li key={step} className="flex gap-2 rounded-lg bg-muted/60 p-3">
                <span className="ltr-nums inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                  {i + 1}
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
          {canOrder ? (
            <Link href="/dashboard/physical-menu/new" className={buttonVariants({ size: 'lg' })}>
              <Plus aria-hidden />
              {t('newOrder')}
            </Link>
          ) : null}
        </div>
        <div className="flex flex-col items-center gap-2 rounded-xl border bg-background p-4" aria-label={t('exampleLabel')}>
          <span className="text-sm font-semibold">{t('exampleItem')}</span>
          <TileStrip tiles="4,500" tone={(p) => (p === 1 || p === 3 ? 'remove' : 'muted')} />
          <ArrowLeftRight aria-hidden className="rotate-90 text-muted-foreground" />
          <TileStrip tiles="5,000" tone={(p) => (p === 1 || p === 3 ? 'add' : 'muted')} />
          <span className="max-w-48 text-center text-xs text-muted-foreground">{t('exampleCaption')}</span>
        </div>
      </CardContent>
    </Card>
  );
}

function OrderCard({ order }: { order: PhysicalMenuOrderView }) {
  const t = useTranslations('physicalMenu');
  const locale = useLocale() as Locale;
  const isRefill = order.kind === 'refill_kit';
  const needsAction = ['draft', 'proof_ready', 'approved'].includes(order.status);
  return (
    <Card>
      <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center">
        <div className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          {isRefill ? <Package aria-hidden /> : <FileText aria-hidden />}
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-bold">
              {isRefill ? t('ui.refillKit') : (order.template?.name ?? t('title'))}
              {!isRefill ? (
                <span className="ltr-nums ms-2 text-sm font-normal text-muted-foreground">
                  {order.size === 'custom' && order.customSizeMm
                    ? `${order.customSizeMm.width}×${order.customSizeMm.height} mm`
                    : order.size}
                  {order.quantity > 1 ? ` × ${order.quantity}` : ''}
                </span>
              ) : null}
            </h3>
            <StatusBadge status={order.status} />
            <SyncBadge tracked={order.tracked} outOfSyncCount={order.outOfSyncCount} layoutChanged={order.layoutChanged} />
          </div>
          <p className="text-sm text-muted-foreground">
            <span className="ltr-nums">{t('ui.orderRef', { ref: orderRef(order.id) })}</span>
            {' · '}
            {dateLabel(order.createdAt, locale)}
            {order.slotCount > 0 ? ` · ${t('ui.items', { count: order.slotCount })}` : ''}
            {order.priceMillimes > 0 ? (
              <>
                {' · '}
                <span className="ltr-nums">{money(order.priceMillimes, locale)}</span>
              </>
            ) : null}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {order.tracked && (order.outOfSyncCount > 0 || order.layoutChanged) ? (
            <Link href={`/dashboard/physical-menu/${order.id}/swap-guide`} className={buttonVariants({ size: 'sm' })}>
              <ArrowLeftRight aria-hidden />
              {t('openSwapGuide')}
            </Link>
          ) : null}
          <Link
            href={`/dashboard/physical-menu/${order.id}`}
            className={buttonVariants({ size: 'sm', variant: needsAction ? 'primary' : 'outline' })}
          >
            {needsAction ? t('ui.continue') : t('ui.view')}
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}

export function PhysicalMenuList({
  venueId,
  canOrder,
  canRead,
}: {
  venueId: string;
  canOrder: boolean;
  canRead: boolean;
}) {
  const t = useTranslations('physicalMenu');
  const list = useQuery({
    queryKey: physicalKeys.list(venueId),
    queryFn: () => api.get<{ items: PhysicalMenuOrderView[] }>('/biz/physical-menu', { query: { venueId } }),
  });
  const orders = list.data?.items ?? [];
  const outOfSync = orders.filter((o) => o.tracked && o.outOfSyncCount > 0);
  return (
    <div className="space-y-6">
      {outOfSync.length > 0 ? (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-xl border border-warning bg-warning/15 p-4">
          <ArrowLeftRight aria-hidden className="text-warning-foreground" />
          <p className="flex-1 font-semibold">
            {t('ui.outOfSyncBanner', { count: outOfSync.reduce((n, o) => n + o.outOfSyncCount, 0) })}
          </p>
          <Link href={`/dashboard/physical-menu/${outOfSync[0]?.id}/swap-guide`} className={buttonVariants({ size: 'sm' })}>
            {t('openSwapGuide')}
          </Link>
        </div>
      ) : null}
      {canRead ? <Hero canOrder={canOrder} /> : <p className="text-sm text-muted-foreground">{t('ui.waiterNote')}</p>}
      <section aria-labelledby="pm-orders" className="space-y-3">
        <h2 id="pm-orders" className="text-lg font-bold">
          {t('myOrders')}
        </h2>
        {list.isPending ? (
          <div className="space-y-3">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        ) : list.isError ? (
          <ErrorState
            title={t('ui.loadError')}
            action={
              <Button variant="outline" onClick={() => void list.refetch()}>
                {t('ui.retry')}
              </Button>
            }
          />
        ) : orders.length === 0 ? (
          <EmptyState
            icon={<FileText aria-hidden />}
            title={t('empty')}
            action={
              canOrder ? (
                <Link href="/dashboard/physical-menu/new" className={cn(buttonVariants())}>
                  <Plus aria-hidden />
                  {t('order')}
                </Link>
              ) : undefined
            }
          />
        ) : (
          <div className="space-y-3">
            {orders.map((order) => (
              <OrderCard key={order.id} order={order} />
            ))}
          </div>
        )}
      </section>
      {orders.some((o) => o.kind === 'refill_kit') ? (
        <p className="text-xs text-muted-foreground">
          <Badge variant="outline">{t('ui.refillKit')}</Badge> {t('ui.refillHint')}
        </p>
      ) : null}
    </div>
  );
}
