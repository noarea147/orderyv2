'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, cn, Dialog, DialogContent, DialogTitle, toast } from '@ordery/ui';
import type { Locale, VenueMenuResponse } from '@ordery/shared';
import { itemName } from '@/app/(qr)/q/_components/types';
import { api, errorMessageKey } from '@/lib/api-client';
import type { BoardResponse } from '@/server/orders/board';
import type { OrderView } from '@/server/orders/dto';
import { CashTicket } from './cash-ticket';
import { formatMoney } from './format';
import { OrderCard, type OrderCardProps } from './order-card';
import { StaffCart } from './staff-cart';
import { due, sectionMatch, stationTickets, type Table, type StationMode } from './station-logic';

interface Props extends Pick<
  OrderCardProps,
  'onStatus' | 'onMarkPaid' | 'onReject' | 'onUnavailable'
> {
  mode: StationMode;
  venueSlug: string;
  venueName: string;
  data: BoardResponse;
  busy: string | null;
  now: number;
  fresh: Set<string>;
}

export function Station({
  mode,
  venueSlug,
  venueName,
  data,
  busy,
  now,
  fresh,
  onStatus,
  onMarkPaid,
  onReject,
  onUnavailable,
}: Props) {
  const { venueId, settings } = data;
  const t = useTranslations('stations');
  const tr = useTranslations();
  const locale = useLocale() as Locale;
  const client = useQueryClient();
  const [tableId, setTableId] = useState('');
  const [zone, setZone] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [cart, setCart] = useState<{ table: Table | null } | null>(null);
  const [checkout, setCheckout] = useState('');
  const [move, setMove] = useState<OrderView | null>(null);
  const [moving, setMoving] = useState(false);
  const storageKey = 'ordery.prep.sections.' + venueId;
  const [selected, setSelected] = useState<string[]>(() => {
    if (typeof window === 'undefined' || mode !== 'prep') return [];
    try {
      const ids: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
      return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [];
    } catch {
      return [];
    }
  });
  const tables = useQuery({
    queryKey: ['station-tables', venueId],
    enabled: mode !== 'prep',
    queryFn: () => api.get<{ items: Table[] }>(`/biz/venues/${venueId}/tables`),
    refetchInterval: 60000,
  });
  const catalog = useQuery({
    queryKey: ['station-catalog', venueId],
    queryFn: () => api.get<VenueMenuResponse>(`/venues/${venueSlug}/menu`),
    refetchInterval: 30000,
  });
  const seats = tables.data?.items ?? [];
  const sections = catalog.data?.menus.flatMap((m) => m.sections) ?? [];
  const activeSections = sections.filter((s) => selected.includes(s.id));
  const sectionIds = new Set(activeSections.flatMap((s) => s.items.map((i) => i.id)));
  const tickets = stationTickets(data.orders, mode);
  const seat = seats.find((s) => s.id === tableId);
  const counter = mode === 'pos';
  const bar = mode === 'prep';
  const money = (value: number) => formatMoney(value, locale);
  const sum = (orders: OrderView[]) =>
    orders.filter(due).reduce((acc, o) => acc + o.totalMillimes, 0);
  const current = data.orders.find((o) => o.id === checkout);
  const filtered = tickets.filter((o) => {
    if (tableId && o.table?.id !== tableId) return false;
    if (zone && zone !== o.table?.zone) return false;
    if (bar && activeSections.length && !sectionMatch(o, sectionIds).matches) return false;
    if (
      counter &&
      ![o.number, o.customerName, o.table?.label].some((v) =>
        v?.toLowerCase().includes(search.toLowerCase().trim()),
      )
    )
      return false;
    if (filter === 'due') return due(o);
    if (filter === 'paid') return o.paymentStatus === 'paid';
    return filter === 'all' || filter === o.status;
  });
  const groups = bar
    ? (['pending', 'accepted', 'preparing'] as const)
    : counter
      ? (['due', 'paid'] as const)
      : (['ready', 'pending'] as const);
  function selectSections(ids: string[]) {
    setSelected(ids);
    try {
      localStorage.setItem(storageKey, JSON.stringify(ids));
    } catch {
      /* Session selection still works. */
    }
  }
  async function transfer(target: string) {
    if (!move?.table || moving) return;
    setMoving(true);
    try {
      await api.patch(`/biz/orders/${move.id}/table`, { venueId, from: move.table.id, to: target });
      setZone('');
      setTableId(target);
      setSearch('');
      setFilter('all');
      setMove(null);
      toast.success(t('moved'));
    } catch (error) {
      toast.error(tr(errorMessageKey(error)));
    } finally {
      setMoving(false);
      void client.invalidateQueries({ queryKey: ['orders-board', venueId] });
    }
  }
  if (cart && catalog.data)
    return (
      <StaffCart
        menu={catalog.data}
        venueId={venueId}
        table={cart.table}
        close={() => {
          setCart(null);
          setFilter('all');
          setSearch('');
        }}
      />
    );
  return (
    <div className="space-y-4" data-testid={'station-' + mode}>
      {(tables.isError || catalog.isError) && (
        <Button
          variant="outline"
          onClick={() => {
            void catalog.refetch();
            if (!bar) void tables.refetch();
          }}
        >
          {tr('errors.generic')} · {tr('common.retry')}
        </Button>
      )}
      {bar ? (
        <details className="rounded-xl border bg-card px-4">
          <summary className="cursor-pointer py-4 font-semibold">
            {t('sections')} ·{' '}
            {activeSections.map((s) => itemName(s, locale)).join(', ') || t('all')}
          </summary>
          <div className="flex flex-wrap gap-2 pb-4">
            <Button variant="outline" onClick={() => selectSections([])}>
              {t('all')}
            </Button>
            {sections.map((s) => (
              <Button
                key={s.id}
                aria-pressed={selected.includes(s.id)}
                variant={selected.includes(s.id) ? 'primary' : 'outline'}
                onClick={() =>
                  selectSections(
                    selected.includes(s.id)
                      ? selected.filter((id) => id !== s.id)
                      : [...selected, s.id],
                  )
                }
              >
                {itemName(s, locale)}
              </Button>
            ))}
          </div>
        </details>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {counter ? (
              <input
                type="search"
                className="h-12 min-w-0 flex-1 rounded-xl border bg-card px-3"
                value={search}
                placeholder={t('filter')}
                aria-label={t('filter')}
                onChange={(e) => setSearch(e.target.value)}
              />
            ) : (
              <select
                className="h-12 rounded-xl border bg-card px-3"
                aria-label={t('zone')}
                value={zone}
                onChange={(e) => {
                  setZone(e.target.value);
                  setTableId('');
                }}
              >
                <option value="">
                  {t('zone')} · {t('all')}
                </option>
                {[...new Set(seats.map((s) => s.zone))].map((z) =>
                  z ? <option key={z}>{z}</option> : null,
                )}
              </select>
            )}
            <select
              className="h-12 max-w-full rounded-xl border bg-card px-3"
              aria-label={t('choose')}
              value={tableId}
              onChange={(e) => {
                setTableId(e.target.value);
                setFilter('all');
                setSearch('');
              }}
            >
              <option value="">{t('choose')}</option>
              {seats
                .filter((s) => !zone || s.zone === zone)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label} · {s.zone}
                  </option>
                ))}
            </select>
            {seat && (
              <Button
                size="xl"
                disabled={!catalog.data || !settings.acceptOrders || !settings.acceptDineIn}
                onClick={() => setCart({ table: seat })}
              >
                {t('take')} · {seat.label}
              </Button>
            )}
            {counter && !seat && (
              <Button
                size="xl"
                disabled={!catalog.data || !settings.acceptOrders || !settings.acceptPickup}
                onClick={() => setCart({ table: null })}
              >
                {t('counter')}
              </Button>
            )}
            {(counter || seat) && (
              <strong className="text-xl">
                {seat ? t('onTab') : t('due')} ·{' '}
                {money(sum(tickets.filter((o) => !seat || o.table?.id === seat.id)))}
              </strong>
            )}
          </div>
          {!counter && !seat && (
            <div className="grid max-h-[35dvh] grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-5 lg:grid-cols-8">
              {seats
                .filter((s) => !zone || s.zone === zone)
                .map((s) => {
                  const here = tickets.filter((o) => o.table?.id === s.id);
                  const ready = here.some((o) => o.status === 'ready');
                  const call = data.serviceRequests.some(
                    (r) => r.table?.id === s.id && r.status === 'open',
                  );
                  return (
                    <button
                      key={s.id}
                      onClick={() => {
                        setTableId(s.id);
                        setFilter('all');
                      }}
                      className={cn(
                        'min-h-20 rounded-xl border-2 bg-card p-2 text-start',
                        here.length > 0 && 'border-primary/50 bg-primary/10',
                        ready && 'border-success bg-success/15',
                        call && 'ring-2 ring-inset ring-warning',
                      )}
                    >
                      <b className="block text-lg">
                        {s.label} {call ? '!' : ''}
                      </b>
                      <span className="text-xs">
                        {ready
                          ? tr('dashboard.orders.columns.ready')
                          : here.length
                            ? money(sum(here))
                            : t('free')}
                      </span>
                    </button>
                  );
                })}
            </div>
          )}
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          className="min-h-11"
          variant={filter === 'all' ? 'secondary' : 'outline'}
          onClick={() => setFilter('all')}
        >
          {t('all')}
        </Button>
        {groups.map((f) => (
          <Button
            className="min-h-11"
            key={f}
            variant={filter === f ? 'secondary' : 'outline'}
            onClick={() => setFilter(f)}
          >
            {f === 'due' || f === 'paid' ? t(f) : tr(`dashboard.orders.columns.${f}`)}
          </Button>
        ))}
      </div>
      {!filtered.length && (
        <p className="py-10 text-center text-lg text-muted-foreground">{t('empty')}</p>
      )}
      <div className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        {filtered.map((order) => (
          <section key={order.id} className="space-y-2">
            <div className="flex items-center justify-between gap-1">
              <strong className="text-sm uppercase tracking-wide">
                {tr(`dashboard.orders.columns.${order.status}`)}
              </strong>
              {!bar && order.table && order.status !== 'served' && (
                <Button variant="outline" className="min-h-11" onClick={() => setMove(order)}>
                  {t('transfer')}
                </Button>
              )}
            </div>
            {bar && activeSections.length > 0 && sectionMatch(order, sectionIds).mixed && (
              <p className="rounded-xl bg-warning/20 p-3 font-medium">{t('mixed')}</p>
            )}
            <OrderCard
              station={mode}
              order={order}
              nowMs={now}
              isNew={fresh.has(order.id)}
              busy={busy === order.id}
              onStatus={onStatus}
              onReject={onReject}
              onUnavailable={onUnavailable}
              onMarkPaid={() => setCheckout(order.id)}
            />
            {counter && (
              <Button
                size="xl"
                className="w-full"
                variant={due(order) ? 'primary' : 'outline'}
                onClick={() => setCheckout(order.id)}
              >
                {due(order) ? t('collect') : t('review')}
              </Button>
            )}
          </section>
        ))}
      </div>
      {current && (
        <CashTicket
          key={current.id + ':' + current.totalMillimes}
          venue={venueName}
          order={current}
          close={() => setCheckout('')}
          busy={busy === current.id}
          pay={() => onMarkPaid(current)}
        />
      )}
      {move && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setMove(null);
          }}
        >
          <DialogContent aria-describedby={undefined}>
            <DialogTitle>
              {t('transfer')} · {move.number} · {move.table?.label}
            </DialogTitle>
            <div className="grid max-h-[60vh] grid-cols-3 gap-2 overflow-y-auto">
              {seats
                .filter((s) => s.id !== move.table?.id)
                .map((s) => (
                  <Button
                    size="xl"
                    key={s.id}
                    disabled={moving}
                    variant="outline"
                    onClick={() => transfer(s.id)}
                  >
                    {s.label}
                  </Button>
                ))}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
