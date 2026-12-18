'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Button, Dialog, DialogContent, DialogHeader, DialogTitle } from '@ordery/ui';
import { orderItemName, orderOptionName, parseTND, type Locale } from '@ordery/shared';
import type { OrderView } from '@/server/orders/dto';
import { formatMoney } from './format';
import { due, splitAmounts } from './station-logic';

export function CashTicket({
  order,
  venue,
  close,
  busy,
  pay,
}: {
  order: OrderView;
  venue: string;
  close: () => void;
  busy: boolean;
  pay: () => void;
}) {
  const t = useTranslations('stations');
  const tr = useTranslations();
  const locale = useLocale() as Locale;
  const [input, setInput] = useState('');
  const [people, setPeople] = useState(1);
  const total = order.totalMillimes;
  const money = (value: number) => formatMoney(value, locale);
  const received = parseTND(input);
  const balance = received === null ? null : received - total;
  const payable = due(order);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        // The live board can confirm payment before the cashier's POST returns.
        if (!open && (!busy || !payable)) close();
      }}
    >
      <DialogContent
        className="max-h-[95dvh] overflow-y-auto sm:max-w-lg"
        aria-describedby={undefined}
      >
        <DialogHeader>
          <DialogTitle>
            {t('ticket')} {order.number}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-3" id="counter-receipt">
          <p className="font-semibold">
            {venue} · {order.number} · {order.table?.label ?? order.customerName}
          </p>
          <p className="text-sm">
            {new Date(order.createdAt).toLocaleString(locale, { timeZone: 'Africa/Tunis' })}
          </p>
          {order.items
            .filter((l) => !l.unavailable)
            .map((l) => (
              <div key={l.id} className="flex justify-between gap-2">
                <div>
                  {l.qty} × {orderItemName(l, locale)}
                  <div className="text-sm">
                    {l.options.map((o) => orderOptionName(o, locale)).join(' · ')}
                  </div>
                </div>
                <span className="shrink-0">{money(l.unitMillimes * l.qty)}</span>
              </div>
            ))}
          <div className="flex justify-between border-t pt-2 text-xl font-bold">
            <span>{t('total')}</span>
            {money(total)}
          </div>
          <p>
            {tr(`ordering.paymentMethod.${order.paymentMethod}`)} ·{' '}
            {tr(`ordering.paymentStatus.${order.paymentStatus}`)}
          </p>
          {!!order.refundDueMillimes && (
            <p>{tr('ordering.board.refundDue', { amount: money(order.refundDueMillimes) })}</p>
          )}
        </div>
        {payable && (
          <>
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="shares">{t('split')}</label>
              <select
                className="h-11 rounded-lg border bg-card px-4"
                id="shares"
                value={people}
                onChange={(e) => setPeople(Number(e.target.value))}
              >
                {Array.from({ length: 20 }, (_, i) => (
                  <option key={i}>{i + 1}</option>
                ))}
              </select>
            </div>
            {people > 1 && (
              <div className="rounded-lg bg-muted p-3 font-semibold">
                {splitAmounts(total, people)
                  .map((s) => s.count + ' × ' + money(s.amount))
                  .join(' + ')}
              </div>
            )}
            <label htmlFor="received">{t('received')}</label>
            <input
              className="h-14 rounded-lg border bg-background px-3 text-2xl"
              id="received"
              inputMode="decimal"
              value={input}
              onChange={(e) => setInput(e.target.value)}
            />
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setInput(String(total / 1000))}>
                {t('exact')}
              </Button>
              {[5, 10, 20, 50]
                .filter((v) => v * 1000 >= total)
                .map((v) => (
                  <Button variant="outline" key={v} onClick={() => setInput(String(v))}>
                    {v}
                  </Button>
                ))}
            </div>
            {balance !== null && (
              <p className="text-xl font-semibold" aria-live="polite">
                {balance < 0 ? t('short') : t('change')} · {money(Math.abs(balance))}
              </p>
            )}
            <Button size="xl" disabled={busy || balance === null || balance < 0} onClick={pay}>
              {tr('ordering.board.markPaid')} · {money(total)}
            </Button>
          </>
        )}
        <Button size="xl" variant="outline" onClick={() => window.print()}>
          {t('receipt')}
        </Button>
        <style>{`@media print {
        body *:not(:has(#counter-receipt), #counter-receipt, #counter-receipt *) {display:none!important}
        body *:has(#counter-receipt) {display:contents!important}
        #counter-receipt, #counter-receipt * {visibility:visible}
        #counter-receipt {position:static; width:100%; color:black; background:white}
      }`}</style>
      </DialogContent>
    </Dialog>
  );
}
