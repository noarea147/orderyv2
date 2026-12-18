'use client';

import { TIME_ZONE, orderItemName, orderOptionName, type Locale, type OrderStatus } from '@ordery/shared';
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  cn,
} from '@ordery/ui';
import { Ban, Banknote, MoreVertical, ShoppingBag, StickyNote, UtensilsCrossed } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { OrderView } from '@/server/orders/dto';
import { formatMoney } from './format';

/** Primary action of each column. */
const NEXT: Partial<Record<OrderStatus, { to: OrderStatus; key: string }>> = {
  pending: { to: 'accepted', key: 'accept' },
  accepted: { to: 'preparing', key: 'startPreparing' },
  preparing: { to: 'ready', key: 'markReady' },
  ready: { to: 'served', key: 'markServed' },
};

export interface OrderCardProps {
  station?: 'pos' | 'prep' | 'waiter';
  order: OrderView;
  nowMs: number;
  isNew: boolean;
  busy: boolean;
  onStatus: (order: OrderView, to: OrderStatus) => void;
  onReject: (order: OrderView, mode: 'rejected' | 'cancelled') => void;
  onUnavailable: (order: OrderView, itemId: string) => void;
  onMarkPaid: (order: OrderView) => void;
}

export function OrderCard({ order, nowMs, isNew, busy, onStatus, onReject, onUnavailable, onMarkPaid, station }: OrderCardProps) {
  const t = useTranslations('dashboard.orders');
  const to = useTranslations('ordering.board');
  const locale = useLocale() as Locale;
  const minutes = Math.max(0, Math.floor((nowMs - Date.parse(order.createdAt)) / 60_000));
  const next = station === 'waiter' && (order.status === 'accepted' || order.status === 'preparing') ? undefined : NEXT[order.status];
  const editable = ['pending', 'accepted', 'preparing'].includes(order.status);
  const late = order.status === 'pending' ? minutes >= 5 : order.status !== 'served' && minutes >= 25;
  const time = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-TN' : locale, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: TIME_ZONE,
  });

  return (
    <article
      className={cn(
        'space-y-3 rounded-2xl border bg-card p-4 shadow-sm',
        station && 'border-t-4 border-t-primary',
        station && order.status === 'ready' && 'border-t-success',
        station && order.status === 'preparing' && 'border-t-secondary',
        station === 'prep' && '[&_li_div]:text-lg',
        isNew && 'ring-2 ring-primary',
        order.status === 'served' && 'opacity-70',
      )}
      aria-label={to('cardLabel', { number: order.number })}
      data-testid="order-card"
      data-order-id={order.id}
      data-status={order.status}
    >
      <header className="flex items-start justify-between gap-2">
        <div>
          <p className="ltr-nums text-2xl font-bold leading-none">{order.number}</p>
          <p className="mt-1 flex items-center gap-1.5 text-base font-semibold">
            {order.type === 'dine_in' ? <UtensilsCrossed className="size-4" aria-hidden /> : <ShoppingBag className="size-4" aria-hidden />}
            {order.table
              ? `${t('table', { table: order.table.label })}${order.table.zone ? ` · ${order.table.zone}` : ''}`
              : station === 'prep' ? t('acceptPickup') : t('pickupFor', { name: order.customerName ?? '—' })}
          </p>
          {order.type === 'pickup' ? (
            <p className="text-sm text-muted-foreground">
              {order.pickupAt ? to('pickupAt', { time: time.format(new Date(order.pickupAt)) }) : to('asap')}
              {station !== 'prep' && order.customerPhone ? (
                <>
                  {' · '}
                  <a href={`tel:${order.customerPhone}`} className="ltr-nums underline-offset-2 hover:underline">
                    {order.customerPhone}
                  </a>
                </>
              ) : null}
            </p>
          ) : station !== 'prep' && order.customerName ? (
            <p className="text-sm text-muted-foreground">{order.customerName}</p>
          ) : null}
        </div>
        <div className="flex flex-col items-end gap-1">
          <span className={cn('ltr-nums whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold', late ? 'bg-destructive/10 text-destructive' : 'bg-muted')}>
            {t('elapsed', { minutes })}
          </span>
          {station !== 'prep' && (editable || order.status === 'ready') ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={to('moreActions', { number: order.number })}>
                  <MoreVertical aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {order.status !== 'pending' ? (
                  <DropdownMenuItem onSelect={() => onReject(order, 'cancelled')} className="text-destructive">
                    <Ban aria-hidden /> {to('cancelOrder')}
                  </DropdownMenuItem>
                ) : null}
                {station !== 'waiter' && order.status === 'accepted' ? (
                  <DropdownMenuItem onSelect={() => onStatus(order, 'ready')}>{t('markReady')}</DropdownMenuItem>
                ) : null}
                {order.status === 'pending' ? (
                  <DropdownMenuItem onSelect={() => onReject(order, 'rejected')} className="text-destructive">
                    <Ban aria-hidden /> {t('reject')}
                  </DropdownMenuItem>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
      </header>

      <ul className="space-y-2">
        {order.items.map((item) => (
          <li key={item.id} className={cn('flex items-start gap-2', item.unavailable && 'text-muted-foreground')}>
            <span className="ltr-nums min-w-7 rounded-md bg-muted px-1.5 text-center text-sm font-bold">{item.qty}</span>
            <div className="min-w-0 flex-1 text-sm">
              <p className={cn('font-semibold', item.unavailable && 'line-through')}>{orderItemName(item, locale)}</p>
              {item.options.length > 0 ? (
                <p className="text-muted-foreground">{item.options.map((o) => orderOptionName(o, locale)).join(' · ')}</p>
              ) : null}
              {item.note ? <p className="font-medium text-warning-foreground">“{item.note}”</p> : null}
              {item.unavailable ? <Badge variant="neutral">{to('unavailable')}</Badge> : null}
            </div>
            {editable && !item.unavailable ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t('markUnavailable') + ` — ${orderItemName(item, locale)}`}
                title={t('markUnavailable')}
                onClick={() => onUnavailable(order, item.id)}
              >
                <Ban aria-hidden />
              </Button>
            ) : null}
          </li>
        ))}
      </ul>

      {order.note ? (
        <p className="flex items-start gap-2 rounded-lg bg-warning/20 px-3 py-2 text-sm font-medium">
          <StickyNote className="mt-0.5 size-4 shrink-0" aria-hidden />
          {order.note}
        </p>
      ) : null}

      {station !== 'prep' && <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
        <span className="ltr-nums text-lg font-bold">{formatMoney(order.totalMillimes, locale)}</span>
        {order.paymentStatus === 'paid' ? (
          <Badge variant="success">{order.paymentMethod === 'konnect' ? to('paidOnline') : to('paid')}</Badge>
        ) : order.paymentMethod === 'cash' && !station ? (
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => onMarkPaid(order)}>
            <Banknote aria-hidden />
            {to('markPaid')}
          </Button>
        ) : (
          <Badge variant="warning">{to('unpaid')}</Badge>
        )}
        {(order.refundDueMillimes ?? 0) > 0 && order.paymentStatus === 'paid' ? (
          <Badge variant="destructive" className="ltr-nums" data-testid="order-refund-due">
            {to('refundDue', { amount: formatMoney(order.refundDueMillimes ?? 0, locale) })}
          </Badge>
        ) : null}
      </div>}

      {next ? (
        <Button
          type="button"
          size="xl"
          className="w-full"
          variant={order.status === 'pending' ? 'primary' : 'secondary'}
          loading={busy}
          disabled={busy}
          onClick={() => onStatus(order, next.to)}
          data-testid={`order-action-${next.to}`}
        >
          {t(next.key)}
        </Button>
      ) : null}
    </article>
  );
}
