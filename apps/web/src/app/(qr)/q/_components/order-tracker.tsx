'use client';

import {
  ORDER_BOARD_COLUMNS,
  TIME_ZONE,
  orderItemName,
  orderOptionName,
  reorderChangeText,
  type Locale,
  type OrderStatus,
  type ReorderResponse,
} from '@ordery/shared';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  buttonVariants,
  cn,
  toast,
} from '@ordery/ui';
import { Check, ChefHat, CircleX, Clock, PartyPopper, Radio, ShoppingBag, UtensilsCrossed } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { api, isApiClientError } from '@/lib/api-client';
import { playChime } from '@/lib/chime';
import { useEventStream } from '@/lib/use-event-stream';
import type { OrderView } from '@/server/orders/dto';
import { contrastOn, useCart, useTick } from './store';
import { money, reorderCartLines } from './types';

interface Props {
  initial: OrderView;
  serverNow: string;
  accessToken: string | null;
  qrToken: string;
  themeColor: string;
  paymentResult: 'success' | 'failed' | null;
}

const STEP_ICON: Record<string, typeof Clock> = {
  pending: Clock,
  accepted: Check,
  preparing: ChefHat,
  ready: PartyPopper,
  served: UtensilsCrossed,
};

/**
 * "Order ready" alert: vibration, chime and toast. If the page was hidden at that moment (locked
 * phone, other tab) it is repeated when the guest comes back, since nobody saw the first one.
 */
function useReadyAlert(notify: () => void): () => void {
  const audio = useRef<AudioContext | null>(null);
  const missed = useRef(false);
  const notifyRef = useRef(notify);
  notifyRef.current = notify;

  const fire = useCallback(() => {
    navigator.vibrate?.([200, 100, 200]);
    playChime(audio.current);
    notifyRef.current();
  }, []);

  useEffect(() => {
    // Browsers only allow sound after a tap (on touch screens `pointerup` counts, `pointerdown` does not).
    const unlock = () => {
      if (!audio.current && typeof AudioContext !== 'undefined') audio.current = new AudioContext();
      void audio.current?.resume();
    };
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || !missed.current) return;
      missed.current = false;
      fire();
    };
    window.addEventListener('pointerup', unlock, { once: true });
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('pointerup', unlock);
      document.removeEventListener('visibilitychange', onVisible);
      void audio.current?.close();
      audio.current = null;
    };
  }, [fire]);

  return useCallback(() => {
    missed.current = document.visibilityState !== 'visible';
    fire();
  }, [fire]);
}

export function OrderTracker({ initial, serverNow, accessToken, qrToken, themeColor, paymentResult }: Props) {
  const locale = useLocale() as Locale;
  const t = useTranslations();
  const router = useRouter();
  const [order, setOrder] = useState<OrderView>(initial);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const cart = useCart(order.venueId);
  const [reordering, setReordering] = useState(false);
  /** Set when the past order cannot be repeated as it was: the guest decides what to do. */
  const [reorderPlan, setReorderPlan] = useState<ReorderResponse | null>(null);
  const previous = useRef<OrderStatus>(initial.status);
  const [clockOffsetMs] = useState(() => Date.parse(serverNow) - Date.now());
  useTick(30_000);
  const alertReady = useReadyAlert(() =>
    toast.success(order.type === 'pickup' ? t('order.readyPickup') : t('order.readyDineIn')),
  );

  const query = accessToken ? `?token=${encodeURIComponent(accessToken)}` : '';
  const status = useEventStream<{ order?: OrderView }>({
    url: `/api/v1/orders/${order.id}/stream${query}`,
    events: ['order.updated'],
    onEvent: ({ data }) => {
      const next = data.order;
      // Broadcast events do not carry the payment page link: keep the one we have.
      if (next) setOrder((current) => (next.paymentUrl === undefined ? { ...next, paymentUrl: current.paymentUrl } : next));
    },
    poll: async () => {
      setOrder(await api.get<OrderView>(`/orders/${order.id}`, { query: { token: accessToken } }));
    },
    enabled: !['served', 'cancelled', 'rejected'].includes(order.status),
  });

  useEffect(() => {
    if (previous.current !== order.status && order.status === 'ready') {
      alertReady();
    }
    previous.current = order.status;
  }, [order.status, alertReady]);

  // Visible from the tab strip / app switcher while the guest is doing something else.
  const readyTitle = order.status === 'ready' ? `● ${t('order.status.ready')} · ${order.number}` : null;
  useEffect(() => {
    if (!readyTitle) return;
    const original = document.title;
    document.title = readyTitle;
    return () => {
      document.title = original;
    };
  }, [readyTitle]);

  const closed = order.status === 'cancelled' || order.status === 'rejected';
  const stepIndex = (ORDER_BOARD_COLUMNS as readonly OrderStatus[]).indexOf(order.status);
  const timeFormat = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-TN' : locale, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: TIME_ZONE,
  });
  const anyUnavailable = order.items.some((i) => i.unavailable);
  // Never promise a time that is already past.
  const readyBy = order.readyBy && Date.parse(order.readyBy) > Date.now() + clockOffsetMs ? new Date(order.readyBy) : null;
  const paymentFailed = paymentResult === 'failed' || order.paymentStatus === 'failed';
  // An online order reaches the venue only once it is paid: say so instead of "waiting for the venue".
  const awaitingPayment = order.status === 'pending' && order.paymentMethod === 'konnect' && order.paymentStatus === 'pending';

  const cancel = async () => {
    setCancelling(true);
    try {
      setOrder(await api.post<OrderView>(`/orders/${order.id}/cancel`, undefined, { query: { token: accessToken } }));
      setConfirmCancel(false);
    } catch {
      toast.error(t('ordering.status.cancelFailed'));
    } finally {
      setCancelling(false);
    }
  };

  const fillCart = (plan: ReorderResponse) => {
    cart.replace(reorderCartLines(plan.lines, locale));
    toast.success(t('order.reorderAdded'));
    router.push(`/q/${qrToken}`);
  };

  const orderAgain = async () => {
    setReordering(true);
    try {
      const plan = await api.get<ReorderResponse>(`/orders/${order.id}/reorder`, { query: { token: accessToken } });
      if (plan.changes.length === 0 && plan.lines.length > 0) fillCart(plan);
      else setReorderPlan(plan);
    } catch (error) {
      const disabled = isApiClientError(error) && error.code === 'ORDERING_DISABLED';
      toast.error(disabled ? t('errors.orderingDisabled') : t('errors.generic'));
    } finally {
      setReordering(false);
    }
  };

  const style = { '--venue': themeColor, '--venue-fg': contrastOn(themeColor), '--venue-soft': `${themeColor}1a` } as CSSProperties;
  const HeadlineIcon = closed ? CircleX : (STEP_ICON[order.status] ?? Clock);

  return (
    <main id="main" style={style} className="mx-auto min-h-dvh max-w-xl space-y-5 px-4 py-6">
      <div className="flex items-center justify-between gap-3">
        <Link href={`/q/${qrToken}`} className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
          {t('ordering.status.backToMenu')}
        </Link>
        {!closed && order.status !== 'served' ? (
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground" aria-live="polite">
            <Radio className={cn('size-3.5', status === 'live' ? 'text-success' : 'text-warning')} aria-hidden />
            {status === 'live' ? t('order.liveUpdates') : t('dashboard.orders.reconnecting')}
          </span>
        ) : null}
      </div>

      <section className="rounded-2xl border bg-card p-5 text-center" aria-live="polite" data-testid="order-status">
        <div
          className={cn(
            'mx-auto mb-3 flex size-16 items-center justify-center rounded-full',
            closed ? 'bg-destructive/10 text-destructive' : 'bg-[var(--venue)] text-[var(--venue-fg)]',
          )}
        >
          <HeadlineIcon className="size-8" aria-hidden />
        </div>
        <p className="text-sm text-muted-foreground">{order.venueName}</p>
        <h1 className="text-2xl font-bold">{t('order.number', { number: order.number })}</h1>
        <p className="mt-1 text-lg font-semibold" data-status={order.status}>
          {t(`order.status.${order.status}`)}
        </p>
        {awaitingPayment ? (
          <p className="mt-2 text-sm font-medium" data-testid="order-payment-required">
            {t('ordering.status.paymentRequired')}
          </p>
        ) : order.status === 'pending' ? (
          <p className="mt-2 text-sm text-muted-foreground">{t('ordering.status.waiting')}</p>
        ) : null}
        {readyBy ? (
          <p className="mt-2 text-sm text-muted-foreground" data-testid="order-ready-by">
            {t('ordering.status.readyAround', { time: timeFormat.format(readyBy) })}
          </p>
        ) : null}
        {order.status === 'ready' ? (
          <p className="mt-2 font-medium text-success">{order.type === 'pickup' ? t('order.readyPickup') : t('order.readyDineIn')}</p>
        ) : null}
        {closed && order.rejectReason ? (
          <p className="mt-2 text-sm text-destructive">{t('order.rejectedReason', { reason: order.rejectReason })}</p>
        ) : null}
        {paymentFailed && closed ? <p className="mt-2 text-sm text-destructive">{t('ordering.status.paymentFailed')}</p> : null}
        {paymentResult === 'success' && order.paymentStatus === 'paid' ? (
          <p className="mt-2 text-sm text-success">{t('ordering.status.paymentSuccess')}</p>
        ) : null}

        {!closed ? (
          <ol className="mt-6 grid grid-cols-5 gap-1" aria-label={t('ordering.status.progress')}>
            {ORDER_BOARD_COLUMNS.map((step, index) => {
              const Icon = STEP_ICON[step] ?? Clock;
              const done = index <= stepIndex;
              return (
                <li key={step} className="flex flex-col items-center gap-1 text-[11px] leading-tight">
                  <span
                    className={cn(
                      'flex size-8 items-center justify-center rounded-full border',
                      done ? 'border-[var(--venue)] bg-[var(--venue)] text-[var(--venue-fg)]' : 'border-border text-muted-foreground',
                    )}
                    aria-hidden
                  >
                    <Icon className="size-4" />
                  </span>
                  <span className={done ? 'font-semibold' : 'text-muted-foreground'}>{t(`dashboard.orders.columns.${step}`)}</span>
                </li>
              );
            })}
          </ol>
        ) : null}
      </section>

      <section className="space-y-3 rounded-2xl border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="flex items-center gap-2 font-medium">
            {order.type === 'pickup' ? <ShoppingBag className="size-4" aria-hidden /> : <UtensilsCrossed className="size-4" aria-hidden />}
            {order.table
              ? t('cart.table', { table: order.table.label })
              : order.pickupAt
                ? t('ordering.status.pickupAt', { time: timeFormat.format(new Date(order.pickupAt)) })
                : t('cart.pickup')}
          </span>
          <span className="text-muted-foreground">
            {t('order.placedAt', { time: timeFormat.format(new Date(order.createdAt)) })}
          </span>
        </div>
        {anyUnavailable ? (
          <p className="rounded-xl bg-warning/20 px-3 py-2 text-sm" role="status">
            {t('ordering.status.itemsUpdated')}
          </p>
        ) : null}
        <ul className="divide-y">
          {order.items.map((item) => (
            <li key={item.id} className={cn('flex justify-between gap-3 py-2 text-sm', item.unavailable && 'text-muted-foreground')}>
              <div>
                <p className={cn('font-medium', item.unavailable && 'line-through')}>
                  <span className="ltr-nums">{item.qty}×</span> {orderItemName(item, locale)}
                </p>
                {item.options.length > 0 ? (
                  <p className="text-xs text-muted-foreground">{item.options.map((o) => orderOptionName(o, locale)).join(' · ')}</p>
                ) : null}
                {item.note ? <p className="text-xs italic text-muted-foreground">“{item.note}”</p> : null}
                {item.unavailable ? <Badge variant="neutral">{t('ordering.status.unavailable')}</Badge> : null}
              </div>
              <span className={cn('ltr-nums shrink-0', item.unavailable && 'line-through')}>
                {money(item.unitMillimes * item.qty, locale)}
              </span>
            </li>
          ))}
        </ul>
        <div className="flex items-center justify-between border-t pt-3 font-bold">
          <span>{t('ordering.status.total')}</span>
          <span className="ltr-nums" data-testid="order-total">
            {money(order.totalMillimes, locale)}
          </span>
        </div>
        <div className="flex items-center justify-between text-sm">
          <span>{t('cart.payment')}</span>
          {order.paymentStatus === 'paid' ? (
            <Badge variant="success">{t('order.paid')}</Badge>
          ) : order.paymentMethod === 'cash' && !closed ? (
            <Badge variant="warning">{t('order.payAtCounter')}</Badge>
          ) : order.paymentStatus === 'pending' && !closed ? (
            <Badge variant="warning">{t('order.paymentPending')}</Badge>
          ) : order.paymentStatus === 'failed' ? (
            <Badge variant="destructive">{t('order.paymentFailed')}</Badge>
          ) : (
            <Badge variant="neutral">{t(`ordering.paymentStatus.${order.paymentStatus}`)}</Badge>
          )}
        </div>
        {(order.refundDueMillimes ?? 0) > 0 && order.paymentStatus === 'paid' ? (
          <p className="ltr-nums text-sm text-muted-foreground" data-testid="order-refund-due">
            {t('order.refundDue', { amount: money(order.refundDueMillimes ?? 0, locale) })}
          </p>
        ) : null}
        {order.paymentUrl && order.paymentStatus === 'pending' && !closed ? (
          <a href={order.paymentUrl} className={cn(buttonVariants({ size: 'lg' }), 'w-full')}>
            {t('ordering.status.payNow')}
          </a>
        ) : null}
      </section>

      <div className="flex flex-col gap-2">
        {order.status === 'pending' ? (
          <Button type="button" variant="outline" onClick={() => setConfirmCancel(true)} data-testid="cancel-order">
            {t('order.cancel')}
          </Button>
        ) : null}
        {closed || order.status === 'served' ? (
          <Button type="button" className="bg-[var(--venue)] text-[var(--venue-fg)] hover:opacity-90" loading={reordering} onClick={orderAgain} data-testid="order-again">
            {t('order.reorder')}
          </Button>
        ) : null}
      </div>

      <Dialog open={reorderPlan !== null} onOpenChange={(open) => !open && setReorderPlan(null)}>
        <DialogContent className="max-w-sm" data-testid="reorder-changes">
          <DialogHeader>
            <DialogTitle>{t('order.reorderTitle')}</DialogTitle>
            <DialogDescription>{reorderPlan?.lines.length === 0 ? t('order.reorderNone') : t('order.reorder')}</DialogDescription>
          </DialogHeader>
          <ul className="list-disc space-y-1 ps-5 text-sm">
            {reorderPlan?.changes.map((change, index) => <li key={index}>{reorderChangeText(change, locale)}</li>)}
          </ul>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setReorderPlan(null)}>
              {t('common.back')}
            </Button>
            {reorderPlan && reorderPlan.lines.length > 0 ? (
              <Button type="button" onClick={() => fillCart(reorderPlan)} data-testid="reorder-continue">
                {t('order.reorderContinue')}
              </Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirmCancel} onOpenChange={setConfirmCancel}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{t('ordering.status.cancelConfirm')}</DialogTitle>
            <DialogDescription>{t('ordering.status.cancelBody')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setConfirmCancel(false)}>
              {t('common.back')}
            </Button>
            <Button type="button" variant="destructive" loading={cancelling} onClick={cancel}>
              {t('order.cancel')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  );
}
