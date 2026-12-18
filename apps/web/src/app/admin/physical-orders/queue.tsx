'use client';

import { PAYMENT_STATUSES, PHYSICAL_MENU_STATUSES, type Locale } from '@ordery/shared';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  FormField,
  Input,
  NativeSelect,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@ordery/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Package } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { api } from '@/lib/api-client';
import type { PhysicalMenuOrderView } from '@/server/physical-menu/orders';
import { dateLabel, money, orderRef } from '@/app/dashboard/physical-menu/_components/format';
import { StatusBadge } from '@/app/dashboard/physical-menu/_components/status';

interface QueuePage {
  items: PhysicalMenuOrderView[];
  nextCursor: string | null;
  countsByStatus: Record<string, number>;
}

export function FulfilmentQueue({
  initialStatus = '',
  initialPaymentStatus = '',
}: {
  initialStatus?: string;
  initialPaymentStatus?: string;
}) {
  const t = useTranslations('physicalMenu');
  const ta = useTranslations('physicalMenu.admin');
  const locale = useLocale() as Locale;
  const [status, setStatus] = useState(initialStatus);
  const [paymentStatus, setPaymentStatus] = useState(initialPaymentStatus);
  const [kind, setKind] = useState('');
  const [q, setQ] = useState('');
  const [drafts, setDrafts] = useState(false);
  const filters = { status: status || undefined, paymentStatus: paymentStatus || undefined, kind: kind || undefined, q: q.trim() || undefined, includeDrafts: drafts ? '1' : undefined };

  const queue = useInfiniteQuery({
    queryKey: ['admin', 'physical-orders', filters],
    queryFn: ({ pageParam }) =>
      api.get<QueuePage>('/admin/physical-orders', { query: { ...filters, limit: 30, cursor: pageParam ?? undefined } }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
  const rows = queue.data?.pages.flatMap((p) => p.items) ?? [];
  const counts = queue.data?.pages[0]?.countsByStatus ?? {};

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" aria-label={ta('filterStatus')}>
        {(['paid', 'in_production', 'shipped'] as const).map((s) => (
          <Button key={s} size="sm" variant={status === s ? 'primary' : 'outline'} onClick={() => setStatus(status === s ? '' : s)}>
            {t(`statuses.${s}`)}
            <Badge variant="neutral" className="ltr-nums">
              {counts[s] ?? 0}
            </Badge>
          </Button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <FormField label={ta('search')}>
          <Input value={q} onChange={(e) => setQ(e.target.value)} type="search" />
        </FormField>
        <FormField label={ta('filterStatus')}>
          <NativeSelect value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">{ta('all')}</option>
            {PHYSICAL_MENU_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`statuses.${s}`)}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField label={ta('filterPayment')}>
          <NativeSelect value={paymentStatus} onChange={(e) => setPaymentStatus(e.target.value)}>
            <option value="">{ta('all')}</option>
            {PAYMENT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`detail.paymentStatuses.${s}` as 'detail.paymentStatuses.paid')}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField label={ta('filterKind')}>
          <NativeSelect value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">{ta('all')}</option>
            <option value="menu">{ta('kindMenu')}</option>
            <option value="refill_kit">{t('ui.refillKit')}</option>
          </NativeSelect>
        </FormField>
        <label className="flex items-end gap-2 pb-2 text-sm">
          <input type="checkbox" checked={drafts} onChange={(e) => setDrafts(e.target.checked)} className="size-4" />
          {ta('includeDrafts')}
        </label>
      </div>
      {queue.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : queue.isError ? (
        <ErrorState title={ta('loadError')} action={<Button onClick={() => void queue.refetch()}>{t('ui.retry')}</Button>} />
      ) : rows.length === 0 ? (
        <EmptyState icon={<Package aria-hidden />} title={ta('empty')} />
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{ta('order')}</TableHead>
                  <TableHead>{ta('venue')}</TableHead>
                  <TableHead>{ta('product')}</TableHead>
                  <TableHead>{ta('filterStatus')}</TableHead>
                  <TableHead>{ta('filterPayment')}</TableHead>
                  <TableHead className="text-end">{ta('amount')}</TableHead>
                  <TableHead>{ta('createdAt')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((o) => (
                  <TableRow key={o.id}>
                    <TableCell>
                      <Link href={`/admin/physical-orders/${o.id}`} className="ltr-nums font-semibold underline">
                        #{orderRef(o.id)}
                      </Link>
                    </TableCell>
                    <TableCell>{o.venueName}</TableCell>
                    <TableCell>
                      {o.kind === 'refill_kit' ? t('ui.refillKit') : `${o.template?.name ?? ''} · ${o.size}`}
                      {o.quantity > 1 ? <span className="ltr-nums"> × {o.quantity}</span> : null}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={o.status} />
                    </TableCell>
                    <TableCell>
                      {o.paymentStatus ? (
                        <Badge variant={o.paymentStatus === 'paid' ? 'success' : 'warning'}>
                          {o.paymentMethod === 'cash' ? `${t('payCod')} · ` : ''}
                          {t(`detail.paymentStatuses.${o.paymentStatus}` as 'detail.paymentStatuses.paid')}
                        </Badge>
                      ) : (
                        '—'
                      )}
                    </TableCell>
                    <TableCell className="ltr-nums text-end">{money(o.priceMillimes, locale)}</TableCell>
                    <TableCell>{dateLabel(o.createdAt, locale)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {queue.hasNextPage ? (
            <Button variant="outline" loading={queue.isFetchingNextPage} onClick={() => void queue.fetchNextPage()}>
              {ta('loadMore')}
            </Button>
          ) : null}
        </>
      )}
    </div>
  );
}
