'use client';

import { useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useQueryClient } from '@tanstack/react-query';
import { Button, toast } from '@ordery/ui';
import type { Locale, MenuItemDto, VenueMenuResponse } from '@ordery/shared';
import { ItemSheet } from '@/app/(qr)/q/_components/item-sheet';
import type { CartLine } from '@/app/(qr)/q/_components/store';
import { itemName } from '@/app/(qr)/q/_components/types';
import { api, errorMessageKey } from '@/lib/api-client';
import { formatMoney } from './format';
import type { Table } from './station-logic';

type Line = Omit<CartLine, 'key'>;

export function StaffCart({
  venueId,
  table,
  menu,
  close,
}: {
  venueId: string;
  table: Table | null;
  menu: VenueMenuResponse;
  close: () => void;
}) {
  const t = useTranslations('stations');
  const tr = useTranslations();
  const locale = useLocale() as Locale;
  const query = useQueryClient();
  const [lines, setLines] = useState<Line[]>([]);
  const [search, setSearch] = useState('');
  const [name, setName] = useState('');
  const [choice, setChoice] = useState<MenuItemDto | null>(null);
  const [sending, setSending] = useState(false);
  const [section, setSection] = useState('');
  const key = useRef('');
  const lock = useRef(false);
  const total = lines.reduce((sum, l) => sum + l.qty * l.unitMillimes, 0);
  const sections = menu.menus.filter((m) => m.activeNow).flatMap((m) => m.sections);
  const items = sections
    .filter((s) => !section || section === s.id)
    .flatMap((s) => s.items)
    .filter((i) => itemName(i, locale).toLowerCase().includes(search.trim().toLowerCase()));

  async function submit() {
    if (lock.current || !lines.length) return;
    lock.current = true;
    setSending(true);
    try {
      key.current ||= Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
        byte.toString(16).padStart(2, '0'),
      ).join('');
      const ticket = await api.post<{ number: string }>(`/biz/venues/${venueId}/orders`, {
        venueId,
        type: table ? 'dine_in' : 'pickup',
        qrToken: table?.qrToken,
        guestName: table ? undefined : name.trim(),
        paymentMethod: 'cash',
        idempotencyKey: key.current,
        items: lines.map(({ itemId, variantId, optionIds, qty, note }) => ({
          itemId,
          variantId,
          optionIds,
          qty,
          note,
        })),
      });
      toast.success(t('sent') + ' · ' + ticket.number);
      void query.invalidateQueries({ queryKey: ['orders-board', venueId] });
      close();
    } catch (error) {
      toast.error(tr(errorMessageKey(error)));
    } finally {
      lock.current = false;
      setSending(false);
    }
  }
  return (
    <section className="space-y-4 rounded-2xl border bg-card p-4" data-testid="staff-cart">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-bold">
          {table ? t('table') + ' ' + table.label : t('counter')}
        </h2>
        <Button
          variant="outline"
          disabled={sending}
          onClick={() => {
            if (!lines.length || window.confirm(t('discard'))) close();
          }}
        >
          {tr('common.cancel')}
        </Button>
      </div>
      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        <div className="min-w-0 space-y-3">
          <input
            className="h-12 w-full rounded-xl border bg-background px-3"
            placeholder={t('search')}
            aria-label={t('search')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="flex gap-2 overflow-x-auto pb-1">
            {[
              { id: '', label: t('all') },
              ...sections.map((s) => ({ id: s.id, label: itemName(s, locale) })),
            ].map((s) => (
              <Button
                key={s.id}
                className="min-h-11 shrink-0"
                variant={section === s.id ? 'primary' : 'outline'}
                onClick={() => setSection(s.id)}
              >
                {s.label}
              </Button>
            ))}
          </div>
          <div className="grid max-h-[37dvh] grid-cols-2 gap-2 overflow-y-auto lg:max-h-[60dvh] xl:grid-cols-3">
            {items.map((i) => (
              <button
                key={i.id}
                disabled={!i.available || sending}
                className="min-h-20 rounded-xl border p-3 text-start font-semibold hover:border-primary disabled:opacity-50"
                onClick={() => setChoice(i)}
              >
                {itemName(i, locale)}
                <span className="block text-sm text-primary">
                  {i.available
                    ? formatMoney(i.variants[0]?.priceMillimes ?? i.priceMillimes, locale)
                    : tr('menu.soldOut')}
                </span>
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-3">
          <h3 className="font-bold">{t('cart')}</h3>
          {!table && (
            <input
              className="h-12 w-full rounded-xl border bg-background px-3"
              placeholder={t('guest')}
              aria-label={t('guest')}
              value={name}
              maxLength={80}
              disabled={sending}
              onChange={(e) => setName(e.target.value)}
            />
          )}
          {lines.map((l, i) => (
            <div className="flex items-center justify-between gap-2 border-b pb-2" key={i}>
              <div>
                <b>
                  {l.qty} × {l.name}
                </b>
                <p className="text-sm">
                  {l.detail} {l.note}
                </p>
                {formatMoney(l.unitMillimes * l.qty, locale)}
              </div>
              <Button
                variant="outline"
                disabled={sending}
                onClick={() => setLines(lines.filter((_, j) => i !== j))}
              >
                {t('remove')}
              </Button>
            </div>
          ))}
          <p>{t('cashOnly')}</p>
          <Button
            size="xl"
            className="w-full"
            disabled={!lines.length || sending || (!table && name.trim().length < 2)}
            onClick={submit}
          >
            {t('send')} · {formatMoney(total, locale)}
          </Button>
        </div>
      </div>
      <ItemSheet
        item={choice}
        blockedReason={null}
        onClose={() => setChoice(null)}
        onAdd={(l) => {
          setLines([...lines, l]);
          setChoice(null);
        }}
      />
    </section>
  );
}
