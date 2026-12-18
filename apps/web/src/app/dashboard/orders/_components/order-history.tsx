'use client';

import { ORDER_STATUSES, TIME_ZONE, orderItemName, type Locale, type OrderStatus, type OrderType } from '@ordery/shared';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Input,
  Label,
  NativeSelect,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  buttonVariants,
  cn,
} from '@ordery/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Download, ReceiptText } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { api } from '@/lib/api-client';
import type { OrderView } from '@/server/orders/dto';
import { formatMoney } from './format';
import type { OrdersScreenProps } from './orders-screen';

interface HistoryPage {
  items: OrderView[];
  nextCursor: string | null;
  summary: { count: number; revenueMillimes: number };
}

const STATUS_VARIANT: Record<OrderStatus, 'success' | 'warning' | 'destructive' | 'neutral' | 'default'> = {
  pending: 'warning',
  accepted: 'default',
  preparing: 'default',
  ready: 'default',
  served: 'success',
  cancelled: 'neutral',
  rejected: 'destructive',
};

export function OrderHistory({ venueId, permissions, features }: OrdersScreenProps) {
  const t = useTranslations('dashboard.orders');
  const to = useTranslations('ordering.history');
  const tr = useTranslations();
  const locale = useLocale() as Locale;
  const [status, setStatus] = useState<OrderStatus | ''>('');
  const [type, setType] = useState<OrderType | ''>('');
  const [from, setFrom] = useState('');
  const [toDate, setToDate] = useState('');

  const filters = useMemo(
    () => ({ status: status || undefined, type: type || undefined, from: from || undefined, to: toDate || undefined }),
    [status, type, from, toDate],
  );

  const history = useInfiniteQuery({
    queryKey: ['orders-history', venueId, filters],
    queryFn: ({ pageParam }) =>
      api.get<HistoryPage>(`/biz/venues/${venueId}/orders`, { query: { ...filters, limit: 30, cursor: pageParam ?? undefined } }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });

  const exportUrl = useMemo(() => {
    const params = new URLSearchParams({ locale });
    for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
    return `/api/v1/biz/venues/${venueId}/orders/export?${params}`;
  }, [filters, locale, venueId]);

  const dateFormat = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-TN' : locale, {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: TIME_ZONE,
  });
  const rows = history.data?.pages.flatMap((p) => p.items) ?? [];
  const summary = history.data?.pages[0]?.summary;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 rounded-2xl border bg-card p-4">
        <div className="space-y-1">
          <Label htmlFor="h-status">{t('filterStatus')}</Label>
          <NativeSelect id="h-status" value={status} onChange={(e) => setStatus(e.target.value as OrderStatus | '')}>
            <option value="">{tr('common.all')}</option>
            {ORDER_STATUSES.map((s) => (
              <option key={s} value={s}>
                {tr(`order.status.${s}`)}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-1">
          <Label htmlFor="h-type">{to('type')}</Label>
          <NativeSelect id="h-type" value={type} onChange={(e) => setType(e.target.value as OrderType | '')}>
            <option value="">{tr('common.all')}</option>
            <option value="dine_in">{tr('order.type.dine_in')}</option>
            <option value="pickup">{tr('order.type.pickup')}</option>
          </NativeSelect>
        </div>
        <div className="space-y-1">
          <Label htmlFor="h-from">{to('from')}</Label>
          <Input id="h-from" type="date" value={from} max={toDate || undefined} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="h-to">{to('to')}</Label>
          <Input id="h-to" type="date" value={toDate} min={from || undefined} onChange={(e) => setToDate(e.target.value)} />
        </div>
        {permissions.export ? (
          <div className="ms-auto space-y-1 text-end">
            {features.csvExport ? (
              <a href={exportUrl} className={buttonVariants({ variant: 'outline' })} download data-testid="export-csv">
                <Download aria-hidden />
                {tr('common.exportCsv')}
              </a>
            ) : (
              <>
                <Button type="button" variant="outline" disabled>
                  <Download aria-hidden />
                  {tr('common.exportCsv')}
                </Button>
                <p className="text-xs text-muted-foreground">{to('exportPlan')}</p>
              </>
            )}
          </div>
        ) : null}
      </div>

      {summary ? (
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {to('summary', { count: summary.count, revenue: formatMoney(summary.revenueMillimes, locale) })}
        </p>
      ) : null}

      {history.isPending ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : history.isError ? (
        <ErrorState title={tr('errors.generic')} action={<Button onClick={() => history.refetch()}>{tr('common.retry')}</Button>} />
      ) : rows.length === 0 ? (
        <EmptyState icon={<ReceiptText aria-hidden />} title={to('empty')} />
      ) : (
        <div className="overflow-x-auto rounded-2xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{to('number')}</TableHead>
                <TableHead>{to('date')}</TableHead>
                <TableHead>{to('where')}</TableHead>
                <TableHead>{to('customer')}</TableHead>
                <TableHead>{to('items')}</TableHead>
                <TableHead className="text-end">{t('revenue')}</TableHead>
                <TableHead>{t('filterStatus')}</TableHead>
                <TableHead>{to('payment')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((order) => (
                <TableRow key={order.id}>
                  <TableCell className="ltr-nums font-semibold">{order.number}</TableCell>
                  <TableCell className="ltr-nums whitespace-nowrap">{dateFormat.format(new Date(order.createdAt))}</TableCell>
                  <TableCell>{order.table ? t('table', { table: order.table.label }) : tr('order.type.pickup')}</TableCell>
                  <TableCell>
                    {order.customerName ?? '—'}
                    {order.customerPhone ? <span className="ltr-nums block text-xs text-muted-foreground">{order.customerPhone}</span> : null}
                  </TableCell>
                  <TableCell className="max-w-72">
                    <span className="line-clamp-2 text-sm">
                      {order.items
                        .filter((i) => !i.unavailable)
                        .map((i) => `${i.qty}× ${orderItemName(i, locale)}`)
                        .join(', ')}
                    </span>
                  </TableCell>
                  <TableCell className="ltr-nums text-end font-semibold">{formatMoney(order.totalMillimes, locale)}</TableCell>
                  <TableCell>
                    <Badge variant={STATUS_VARIANT[order.status]}>{tr(`order.status.${order.status}`)}</Badge>
                  </TableCell>
                  <TableCell className={cn('text-sm', order.paymentStatus !== 'paid' && 'text-muted-foreground')}>
                    {tr(`ordering.paymentMethod.${order.paymentMethod}`)} · {tr(`ordering.paymentStatus.${order.paymentStatus}`)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {history.hasNextPage ? (
        <div className="flex justify-center">
          <Button type="button" variant="outline" loading={history.isFetchingNextPage} onClick={() => history.fetchNextPage()}>
            {tr('common.loadMore')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
