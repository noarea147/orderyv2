'use client';

import { ORDER_BOARD_COLUMNS, orderItemName, type Locale, type OrderStatus } from '@ordery/shared';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  ErrorState,
  Label,
  Skeleton,
  Switch,
  Textarea,
  cn,
  toast,
} from '@ordery/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, BellOff, BellRing, Lock, Radio, ReceiptText, Volume2, VolumeX } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, errorMessageKey } from '@/lib/api-client';
import { useEventStream } from '@/lib/use-event-stream';
import type { BoardResponse } from '@/server/orders/board';
import type { OrderView } from '@/server/orders/dto';
import type { ServiceRequestDto } from '@/server/orders/service-requests';
import { overdueOrders, useOrderAlerts, useReminder } from './alerts';
import { formatMoney } from './format';
import { OrderCard } from './order-card';
import { Station } from './station';
import type { OrdersScreenProps } from './orders-screen';

const REASON_PRESETS = ['busy', 'closingSoon', 'outOfStock', 'kitchenClosed'] as const;

type BoardEvent =
  | { type?: string; order?: OrderView; at?: string }
  | { request?: ServiceRequestDto; at?: string };

export function OrderBoard({ venueId, venueSlug, station, venueName, permissions, features }: OrdersScreenProps) {
  const t = useTranslations('dashboard.orders');
  const to = useTranslations('ordering.board');
  const tr = useTranslations();
  const locale = useLocale() as Locale;
  const queryClient = useQueryClient();
  const queryKey = useMemo(() => ['orders-board', venueId], [venueId]);
  const alerts = useOrderAlerts();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [busy, setBusy] = useState<string | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [rejecting, setRejecting] = useState<{ order: OrderView; mode: 'rejected' | 'cancelled' } | null>(null);
  const [reason, setReason] = useState('');
  const [unavailable, setUnavailable] = useState<{ order: OrderView; itemId: string } | null>(null);
  const unavailableLine = unavailable?.order.items.find((i) => i.id === unavailable.itemId);
  const known = useRef<Set<string> | null>(null);
  const ready = useRef<Set<string> | null>(null);
  const knownRequests = useRef<Set<string> | null>(null);

  const board = useQuery({
    queryKey,
    queryFn: () => api.get<BoardResponse>(`/biz/venues/${venueId}/orders/board`),
    refetchInterval: 60_000,
    enabled: features.ordering,
  });

  // Clock of the "x min ago" chips, and the server clock offset (the server time may be mocked).
  const offset = useMemo(() => (board.data ? Date.parse(board.data.at) - board.dataUpdatedAt : 0), [board.data, board.dataUpdatedAt]);
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  // A missed order keeps ringing until someone answers it.
  const overdue = overdueOrders(board.data?.orders ?? [], nowMs + offset).length;
  useReminder(overdue > 0, () => alerts.alert(to('waitingReminder', { count: overdue }), venueName));

  const highlight = useCallback((id: string) => {
    setFresh((s) => new Set(s).add(id));
    setTimeout(() => setFresh((s) => {
      const next = new Set(s);
      next.delete(id);
      return next;
    }), 60_000);
  }, []);

  const notifyNew = useCallback(
    (order: OrderView) => {
      highlight(order.id);
      const where = order.table ? t('table', { table: order.table.label }) : t('pickupFor', { name: order.customerName ?? '' });
      alerts.alert(`${t('newOrder')} ${order.number}`, station === 'prep' ? venueName : `${where} · ${formatMoney(order.totalMillimes, locale)}`);
    },
    [alerts, highlight, locale, t, station, venueName],
  );

  const notifyRequest = useCallback(
    (request: ServiceRequestDto) => {
      if (station === 'prep') return;
      const label = request.table?.label ?? '';
      alerts.alert(request.type === 'bill' ? to('billRequest', { table: label }) : to('waiterCall', { table: label }), venueName);
    },
    [alerts, to, venueName, station],
  );

  // Orders and table calls that appear through polling (SSE down, or the event was published in
  // another server instance than the one holding our stream) also ring once.
  useEffect(() => {
    if (!board.data) return;
    if (station === 'waiter') {
      const current = board.data.orders.filter(o => o.status === 'ready' && o.table);
      const previous = ready.current;
      if (previous) for (const order of current) {
        if (previous.has(order.id)) continue;
        alerts.alert(t('columns.ready'), `${order.table?.label} · ${order.number}`);
        if (alerts.soundOn) navigator.vibrate?.([150, 80, 150]);
      }
      ready.current = new Set(current.map(o => o.id));
    }
    const ids = new Set(board.data.orders.map((o) => o.id));
    if (known.current) {
      for (const order of board.data.orders) {
        if (!known.current.has(order.id) && order.status === 'pending') notifyNew(order);
      }
    }
    known.current = ids;
    const requestIds = new Set(board.data.serviceRequests.map((r) => r.id));
    if (knownRequests.current) {
      for (const request of board.data.serviceRequests) {
        if (!knownRequests.current.has(request.id) && request.status === 'open') notifyRequest(request);
      }
    }
    knownRequests.current = requestIds;
  }, [board.data, notifyNew, notifyRequest, station, alerts, t]);

  const upsertOrder = useCallback(
    (order: OrderView) => {
      queryClient.setQueryData<BoardResponse>(queryKey, (data) => {
        if (!data) return data;
        const others = data.orders.filter((o) => o.id !== order.id);
        const visible = order.status !== 'cancelled' && order.status !== 'rejected';
        return { ...data, orders: visible ? [...others, order] : others };
      });
    },
    [queryClient, queryKey],
  );

  const upsertRequest = useCallback(
    (request: ServiceRequestDto) => {
      queryClient.setQueryData<BoardResponse>(queryKey, (data) =>
        data ? { ...data, serviceRequests: [...data.serviceRequests.filter((r) => r.id !== request.id), request] } : data,
      );
    },
    [queryClient, queryKey],
  );

  const stream = useEventStream<BoardEvent>({
    url: features.ordering ? `/api/v1/biz/venues/${venueId}/orders/stream` : null,
    events: ['order.created', 'order.updated', 'service.created', 'service.updated'],
    onEvent: ({ type, data }) => {
      if ('order' in data && data.order) {
        const isNew = !known.current?.has(data.order.id);
        known.current?.add(data.order.id);
        upsertOrder(data.order);
        if (type === 'order.created' || (isNew && data.order.status === 'pending')) notifyNew(data.order);
      } else if ('request' in data && data.request) {
        const isNew = !knownRequests.current?.has(data.request.id);
        knownRequests.current?.add(data.request.id);
        upsertRequest(data.request);
        if (type === 'service.created' && isNew) notifyRequest(data.request);
      }
    },
    poll: () => queryClient.invalidateQueries({ queryKey }),
    // The stream alone is not enough on a multi-instance deployment: look every 8 s as well.
    livePollIntervalMs: 8000,
  });

  const run = async (key: string, action: () => Promise<OrderView>) => {
    setBusy(key);
    try {
      upsertOrder(await action());
    } catch (error) {
      toast.error(tr(errorMessageKey(error)));
      await queryClient.invalidateQueries({ queryKey });
    } finally {
      setBusy(null);
    }
  };

  const setStatus = (order: OrderView, status: OrderStatus, why?: string) =>
    run(order.id, () => api.patch<OrderView>(`/biz/orders/${order.id}`, { status, reason: why ?? null }));

  const updateSetting = async (field: 'acceptOrders' | 'acceptDineIn' | 'acceptPickup', value: boolean) => {
    const previous = board.data?.settings;
    queryClient.setQueryData<BoardResponse>(queryKey, (data) => (data ? { ...data, settings: { ...data.settings, [field]: value } } : data));
    try {
      await api.patch(`/biz/venues/${venueId}/settings`, { [field]: value });
      toast.success(tr('common.saved'));
    } catch (error) {
      queryClient.setQueryData<BoardResponse>(queryKey, (data) => (data && previous ? { ...data, settings: previous } : data));
      toast.error(tr(errorMessageKey(error)));
    }
  };

  const acknowledge = async (request: ServiceRequestDto) => {
    try {
      upsertRequest(await api.patch<ServiceRequestDto>(`/biz/service-requests/${request.id}`, { status: 'acknowledged' }));
    } catch (error) {
      toast.error(tr(errorMessageKey(error)));
    }
  };

  if (!features.ordering) {
    return (
      <EmptyState
        icon={<Lock aria-hidden />}
        title={t('planRequired')}
        description={to('planRequiredBody')}
        action={
          permissions.settings ? (
            <Button asChild>
              <Link href="/dashboard/billing">{to('upgrade')}</Link>
            </Button>
          ) : null
        }
      />
    );
  }
  if (board.isPending) {
    return (
      <div className="grid gap-4 md:grid-cols-3 xl:grid-cols-5">
        {ORDER_BOARD_COLUMNS.map((c) => (
          <Skeleton key={c} className="h-64 rounded-2xl" />
        ))}
      </div>
    );
  }
  if (!board.data) {
    return <ErrorState title={tr('errors.generic')} action={<Button onClick={() => board.refetch()}>{tr('common.retry')}</Button>} />;
  }

  const data = board.data;
  const serverNow = nowMs + offset;
  const openRequests = data.serviceRequests.filter((r) => r.status === 'open');
  const pendingCount = data.orders.filter((o) => o.status === 'pending').length;

  return (
    <div className="space-y-4">
      <PendingTitle count={pendingCount} />
      {board.isError && (
        <div role="alert" className="flex items-center justify-between rounded-xl bg-warning/20 p-3">
          {t('reconnecting')}
          <Button variant="outline" onClick={() => board.refetch()}>{tr('common.retry')}</Button>
        </div>
      )}
      <div className={cn("flex flex-wrap items-center gap-x-6 gap-y-3 rounded-2xl border bg-card", station ? "p-2" : "p-4")}>
        {!station && <>
        <ToggleRow
          id="accept-orders"
          label={t('acceptOrders')}
          checked={data.settings.acceptOrders}
          disabled={!permissions.settings}
          onChange={(v) => updateSetting('acceptOrders', v)}
        />
        <ToggleRow
          id="accept-dine-in"
          label={t('acceptDineIn')}
          checked={data.settings.acceptDineIn}
          disabled={!permissions.settings || !data.settings.acceptOrders}
          onChange={(v) => updateSetting('acceptDineIn', v)}
        />
        <ToggleRow
          id="accept-pickup"
          label={t('acceptPickup')}
          checked={data.settings.acceptPickup}
          disabled={!permissions.settings || !data.settings.acceptOrders}
          onChange={(v) => updateSetting('acceptPickup', v)}
        />
        </>}
        <div className={cn("flex flex-wrap items-center gap-2", station ? "w-full justify-end [&>span]:me-auto" : "ms-auto")}>
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground" aria-live="polite">
            <Radio className={cn('size-3.5', stream === 'live' ? 'text-success' : 'text-warning')} aria-hidden />
            {stream === 'live' ? t('live') : t('reconnecting')}
          </span>
          <Button type="button" variant="outline" size="sm" onClick={alerts.toggleSound} aria-pressed={alerts.soundOn}>
            {alerts.soundOn ? <Volume2 aria-hidden /> : <VolumeX aria-hidden />}
            {alerts.soundOn ? t('soundOn') : t('soundOff')}
          </Button>
          {alerts.permission === 'default' ? (
            <Button type="button" variant="outline" size="sm" onClick={alerts.requestPermission}>
              <Bell aria-hidden />
              {t('enableNotifications')}
            </Button>
          ) : alerts.permission === 'denied' ? (
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              <BellOff className="size-3.5" aria-hidden />
              {to('notificationsBlocked')}
            </span>
          ) : null}
        </div>
        {!station && <p className="w-full text-sm text-muted-foreground">
          {to('today', { count: data.today.orders, revenue: formatMoney(data.today.revenueMillimes, locale) })}
          {!permissions.settings ? ` · ${to('settingsReadOnly')}` : ''}
        </p>}
        {!data.settings.acceptOrders ? (
          <p className="w-full rounded-lg bg-warning/20 px-3 py-2 text-sm font-medium" role="status">
            {to('paused')}
          </p>
        ) : null}
      </div>

      {station !== 'prep' && data.serviceRequests.length > 0 ? (
        <section aria-labelledby="service-lane" className="rounded-2xl border border-secondary/30 bg-secondary/5 p-4">
          <h2 id="service-lane" className="mb-3 flex items-center gap-2 font-semibold">
            <BellRing className="size-4" aria-hidden />
            {to('serviceLane')} {openRequests.length > 0 ? <span className="ltr-nums">({openRequests.length})</span> : null}
          </h2>
          <ul className="flex flex-wrap gap-3">
            {data.serviceRequests.map((request) => {
              const minutes = Math.max(0, Math.floor((serverNow - Date.parse(request.createdAt)) / 60_000));
              return (
                <li
                  key={request.id}
                  className={cn(
                    'flex min-w-56 items-center gap-3 rounded-xl border bg-card px-4 py-3',
                    request.status === 'acknowledged' && 'opacity-50',
                  )}
                  data-testid="service-request"
                >
                  {request.type === 'bill' ? <ReceiptText className="size-5 text-secondary" aria-hidden /> : <BellRing className="size-5 text-primary" aria-hidden />}
                  <div className="flex-1 text-sm">
                    <p className="font-semibold">
                      {request.type === 'bill'
                        ? to('billRequest', { table: request.table?.label ?? '' })
                        : to('waiterCall', { table: request.table?.label ?? '' })}
                    </p>
                    <p className="text-muted-foreground">
                      {t('elapsed', { minutes })}
                      {request.note ? ` · ${noteLabel(request.note, to)}` : ''}
                    </p>
                  </div>
                  {request.status === 'open' ? (
                    <Button type="button" size={station ? 'lg' : 'sm'} onClick={() => acknowledge(request)}>
                      {to('acknowledge')}
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {station ? (
        <Station mode={station} venueSlug={venueSlug} venueName={venueName} data={data} now={serverNow}
          busy={busy} fresh={fresh} onStatus={setStatus}
          onReject={(order, mode) => { setReason(''); setRejecting({ order, mode }); }}
          onUnavailable={(order, itemId) => setUnavailable({ order, itemId })}
          onMarkPaid={order => run(order.id, () => api.post<OrderView>(`/biz/orders/${order.id}/mark-paid`))}
        />
      ) : <div className="-mx-4 overflow-x-auto px-4 pb-2">
        <div className="grid auto-cols-[minmax(17rem,1fr)] grid-flow-col gap-4">
          {ORDER_BOARD_COLUMNS.map((column) => {
            const orders = data.orders
              .filter((o) => o.status === column)
              .sort((a, b) =>
                column === 'served'
                  ? Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
                  : Date.parse(a.createdAt) - Date.parse(b.createdAt),
              );
            return (
              <section key={column} aria-labelledby={`col-${column}`} className="flex min-h-[60vh] flex-col rounded-2xl bg-muted/50 p-3" data-testid={`column-${column}`}>
                <h2
                  id={`col-${column}`}
                  className={cn(
                    'mb-3 flex items-center justify-between rounded-lg px-1 text-sm font-semibold uppercase tracking-wide text-muted-foreground',
                    column === 'pending' && overdue > 0 && 'bg-warning/30 text-foreground motion-safe:animate-pulse',
                  )}
                  data-overdue={column === 'pending' && overdue > 0 ? overdue : undefined}
                >
                  {t(`columns.${column}`)}
                  <span className="ltr-nums rounded-full bg-card px-2 py-0.5 text-xs">{orders.length}</span>
                </h2>
                <div className="space-y-3">
                  {orders.length === 0 ? (
                    <p className="px-1 py-6 text-center text-sm text-muted-foreground">{column === 'pending' ? t('empty') : '—'}</p>
                  ) : (
                    orders.map((order) => (
                      <OrderCard
                        key={order.id}
                        order={order}
                        nowMs={serverNow}
                        isNew={fresh.has(order.id)}
                        busy={busy === order.id}
                        onStatus={(o, status) => setStatus(o, status)}
                        onReject={(o, mode) => {
                          setReason('');
                          setRejecting({ order: o, mode });
                        }}
                        onUnavailable={(o, itemId) => setUnavailable({ order: o, itemId })}
                        onMarkPaid={(o) => run(o.id, () => api.post<OrderView>(`/biz/orders/${o.id}/mark-paid`))}
                      />
                    ))
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </div>}

      <Dialog open={rejecting !== null} onOpenChange={(open) => !open && setRejecting(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {rejecting?.mode === 'cancelled' ? to('cancelTitle', { number: rejecting.order.number }) : to('rejectTitle', { number: rejecting?.order.number ?? '' })}
            </DialogTitle>
            <DialogDescription>{to('reasonHelp')}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap gap-2">
            {REASON_PRESETS.map((preset) => (
              <Button key={preset} type="button" variant="outline" size="sm" onClick={() => setReason(tr(`ordering.reasons.${preset}`))}>
                {tr(`ordering.reasons.${preset}`)}
              </Button>
            ))}
          </div>
          <div className="space-y-2">
            <Label htmlFor="reject-reason">{t('rejectReason')}</Label>
            <Textarea id="reject-reason" value={reason} maxLength={200} rows={3} onChange={(e) => setReason(e.target.value)} />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setRejecting(null)}>
              {tr('common.back')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={rejecting?.mode === 'rejected' && reason.trim().length === 0}
              loading={busy === rejecting?.order.id}
              onClick={async () => {
                if (!rejecting) return;
                await setStatus(rejecting.order, rejecting.mode, reason.trim() || undefined);
                setRejecting(null);
              }}
              data-testid="confirm-reject"
            >
              {rejecting?.mode === 'cancelled' ? to('cancelOrder') : t('reject')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={unavailable !== null} onOpenChange={(open) => !open && setUnavailable(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t('markUnavailable')}</DialogTitle>
            <DialogDescription>
              {to('unavailableConfirm', {
                item: unavailableLine ? orderItemName(unavailableLine, locale) : '',
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setUnavailable(null)}>
              {tr('common.back')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              loading={busy === unavailable?.order.id}
              onClick={async () => {
                if (!unavailable) return;
                const { order, itemId } = unavailable;
                await run(order.id, () => api.post<OrderView>(`/biz/orders/${order.id}/items/${itemId}/unavailable`, { soldOut: true }));
                setUnavailable(null);
              }}
            >
              {tr('common.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Bill requests store the payment preference first ("card · …"). */
function noteLabel(note: string, to: (key: string) => string): string {
  const [first, ...rest] = note.split(' · ');
  const pref = first === 'card' ? to('payCard') : first === 'cash' ? to('payCash') : first;
  return [pref, ...rest].join(' · ');
}

function ToggleRow({
  id,
  label,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />
      <Label htmlFor={id} className="text-sm font-medium">
        {label}
      </Label>
    </div>
  );
}

/** "(2) Orders" in the tab title while orders wait for confirmation. */
function PendingTitle({ count }: { count: number }) {
  const base = useRef<string | null>(null);
  useEffect(() => {
    if (base.current === null) base.current = document.title.replace(/^\(\d+\)\s*/, '');
    document.title = count > 0 ? `(${count}) ${base.current}` : base.current;
  }, [count]);
  useEffect(
    () => () => {
      if (base.current !== null) document.title = base.current;
    },
    [],
  );
  return null;
}
