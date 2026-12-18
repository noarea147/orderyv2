'use client';

import type { Locale, MenuDto, OrderType, PaymentMethod, QrContext } from '@ordery/shared';
import { isTunisianPhone, orderErrorNeedsNewKey, TIME_ZONE } from '@ordery/shared';
import {
  Button,
  FormField,
  Input,
  NativeSelect,
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  Textarea,
  cn,
  toast,
} from '@ordery/ui';
import { Banknote, CreditCard, Minus, Plus, ShoppingBag, Trash2, UtensilsCrossed } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { api, isApiClientError } from '@/lib/api-client';
import type { OrderView } from '@/server/orders/dto';
import { useCart, useDeviceOrders, useIdempotencyKey } from './store';
import { cartLineLabels, money, type QrMenuVenue } from './types';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  qrToken: string;
  venue: QrMenuVenue;
  context: QrContext;
  /** Menus on screen: cart lines are shown in the current language. */
  menus: MenuDto[];
  user: { name: string; phone: string | null } | null;
  /** serverNow − Date.now() at page load (the server clock may be mocked). */
  clockOffsetMs: number;
}

const SLOT_MS = 15 * 60_000;

function pickupSlots(nowMs: number, prepMinutes: number, closesAt: string | null): Date[] {
  const earliest = nowMs + prepMinutes * 60_000;
  const start = Math.ceil(earliest / SLOT_MS) * SLOT_MS;
  const limit = closesAt ? Date.parse(closesAt) - 5 * 60_000 : nowMs + 4 * 3600_000;
  const slots: Date[] = [];
  for (let t = start; t <= limit && slots.length < 16; t += SLOT_MS) slots.push(new Date(t));
  return slots;
}

export function CartSheet({ open, onOpenChange, qrToken, venue, context, menus, user, clockOffsetMs }: Props) {
  const locale = useLocale() as Locale;
  const t = useTranslations();
  const router = useRouter();
  const cart = useCart(venue.id);
  const deviceOrders = useDeviceOrders(venue.id);
  const idem = useIdempotencyKey(venue.id);

  const canDineIn = context.dineInEnabled && context.table !== null;
  const canPickup = context.pickupEnabled;
  const [type, setType] = useState<OrderType>(canDineIn ? 'dine_in' : 'pickup');
  const [pickupAt, setPickupAt] = useState<string>('');
  const [name, setName] = useState(user?.name ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [payment, setPayment] = useState<PaymentMethod>('cash');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const timeFormat = useMemo(
    () => new Intl.DateTimeFormat(locale === 'ar' ? 'ar-TN' : locale, { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TIME_ZONE }),
    [locale],
  );
  // Recomputed whenever the sheet opens (slots move with time).
  const slots = useMemo(
    () => pickupSlots(Date.now() + clockOffsetMs, venue.pickupPrepMinutes, venue.open.closesAt),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [open, clockOffsetMs, venue.pickupPrepMinutes, venue.open.closesAt],
  );

  const belowMin = cart.totalMillimes < venue.minOrderMillimes;
  const guest = user === null;
  const lines = cart.lines.map((line) => ({ ...line, ...cartLineLabels(line, menus, locale) }));

  const validate = (): boolean => {
    const next: Record<string, string> = {};
    if (type === 'pickup') {
      if (guest && name.trim().length < 2) next.guestName = t('errors.required');
      if ((guest || phone.trim()) && !isTunisianPhone(phone)) next.guestPhone = t('errors.invalidPhone');
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const place = async () => {
    if (!validate() || cart.lines.length === 0 || belowMin) return;
    setSubmitting(true);
    try {
      const body = {
        venueId: venue.id,
        type,
        qrToken,
        items: cart.lines.map((l) => ({ itemId: l.itemId, variantId: l.variantId, optionIds: l.optionIds, qty: l.qty, note: l.note })),
        note: note.trim() || null,
        paymentMethod: payment,
        pickupAt: type === 'pickup' && pickupAt ? pickupAt : null,
        guestName: type === 'pickup' ? name.trim() || null : undefined,
        guestPhone: type === 'pickup' ? phone.trim() || null : undefined,
      };
      const order = await api.post<OrderView>('/orders', body, { headers: { 'idempotency-key': idem.get(body) } });
      deviceOrders.remember({
        id: order.id,
        token: order.accessToken ?? '',
        number: order.number,
        at: order.createdAt,
      });
      cart.clear();
      idem.reset();
      if (order.paymentUrl) {
        toast.success(t('ordering.checkout.redirecting'));
        window.location.assign(order.paymentUrl);
        return;
      }
      onOpenChange(false);
      router.push(`/q/${qrToken}/order/${order.id}?t=${encodeURIComponent(order.accessToken ?? '')}`);
    } catch (error) {
      setSubmitting(false);
      if (!isApiClientError(error)) {
        toast.error(t('errors.network'));
        return;
      }
      const details = (error.details ?? {}) as { reason?: string; item?: string; fieldErrors?: Record<string, string[]> };
      // A final answer (refused, or the online payment could not start): the next attempt is a new
      // order, so it gets a new key.
      if (orderErrorNeedsNewKey(error)) idem.reset();
      switch (error.code) {
        case 'VALIDATION_ERROR': {
          const fields = error.fieldErrors;
          const mapped: Record<string, string> = {};
          if (fields.guestPhone) mapped.guestPhone = t('errors.invalidPhone');
          if (fields.guestName) mapped.guestName = t('errors.required');
          if (fields.pickupAt) mapped.pickupAt = t('ordering.checkout.tooEarly');
          setErrors(mapped);
          toast.error(Object.keys(mapped).length ? t('errors.validation') : t('ordering.checkout.checkItems'));
          return;
        }
        case 'ITEM_UNAVAILABLE':
          toast.error(details.item ? t('errors.itemUnavailable', { item: details.item }) : t('ordering.checkout.checkItems'));
          router.refresh();
          return;
        case 'VENUE_CLOSED':
          toast.error(t('errors.venueClosed'));
          return;
        case 'ORDERING_DISABLED':
          toast.error(t('errors.orderingDisabled'));
          router.refresh();
          return;
        case 'RATE_LIMITED':
          toast.error(t('errors.rateLimited'));
          return;
        case 'PAYMENT_FAILED':
          toast.error(t('ordering.checkout.onlinePaymentUnavailable'));
          return;
        default:
          if (details.reason === 'min_order') {
            toast.error(t('cart.minOrder', { amount: money(venue.minOrderMillimes, locale) }));
            return;
          }
          toast.error(t('errors.generic'));
      }
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" closeLabel={t('common.close')} className="mx-auto max-h-[92dvh] max-w-xl gap-5 p-5">
        <SheetHeader className="text-start">
          <SheetTitle className="text-xl">{t('cart.title')}</SheetTitle>
        </SheetHeader>

        {cart.lines.length === 0 ? (
          <p className="py-8 text-center text-muted-foreground">{t('cart.empty')}</p>
        ) : (
          <>
            <ul className="divide-y rounded-xl border" aria-label={t('cart.title')}>
              {lines.map((line) => (
                <li key={line.key} className="flex items-start gap-3 p-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{line.name}</p>
                    {line.detail ? <p className="text-sm text-muted-foreground">{line.detail}</p> : null}
                    {line.note ? <p className="text-sm italic text-muted-foreground">“{line.note}”</p> : null}
                    <p className="ltr-nums mt-1 text-sm font-semibold">{money(line.unitMillimes * line.qty, locale)}</p>
                  </div>
                  <div className="flex items-center gap-1" role="group" aria-label={t('ordering.qr.quantity')}>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      aria-label={line.qty === 1 ? t('cart.remove') : t('ordering.qr.decrease')}
                      onClick={() => cart.setQty(line.key, line.qty - 1)}
                    >
                      {line.qty === 1 ? <Trash2 aria-hidden /> : <Minus aria-hidden />}
                    </Button>
                    <span className="ltr-nums w-7 text-center font-semibold">{line.qty}</span>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      aria-label={t('ordering.qr.increase')}
                      disabled={line.qty >= 20}
                      onClick={() => cart.setQty(line.key, line.qty + 1)}
                    >
                      <Plus aria-hidden />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>

            {canDineIn && canPickup ? (
              <fieldset>
                <legend className="mb-2 text-sm font-semibold">{t('ordering.checkout.howTitle')}</legend>
                <div className="grid grid-cols-2 gap-2">
                  {(['dine_in', 'pickup'] as const).map((value) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={type === value}
                      onClick={() => setType(value)}
                      className={cn(
                        'tap-target flex items-center justify-center gap-2 rounded-xl border px-3 py-3 text-sm font-medium',
                        type === value ? 'border-[var(--venue)] bg-[var(--venue-soft)]' : 'border-border',
                      )}
                    >
                      {value === 'dine_in' ? <UtensilsCrossed className="size-4" aria-hidden /> : <ShoppingBag className="size-4" aria-hidden />}
                      {value === 'dine_in' ? t('cart.table', { table: context.table?.label ?? '' }) : t('cart.pickup')}
                    </button>
                  ))}
                </div>
              </fieldset>
            ) : (
              <p className="flex items-center gap-2 rounded-xl bg-muted px-4 py-3 text-sm font-medium">
                {type === 'dine_in' ? <UtensilsCrossed className="size-4" aria-hidden /> : <ShoppingBag className="size-4" aria-hidden />}
                {type === 'dine_in' ? t('cart.table', { table: context.table?.label ?? '' }) : t('cart.pickup')}
              </p>
            )}

            {type === 'pickup' ? (
              <FormField label={t('cart.pickupTime')} error={errors.pickupAt}>
                <NativeSelect value={pickupAt} onChange={(e) => setPickupAt(e.target.value)}>
                  <option value="">
                    {t('ordering.checkout.asap', { minutes: venue.pickupPrepMinutes })}
                  </option>
                  {slots.map((slot) => (
                    <option key={slot.toISOString()} value={slot.toISOString()}>
                      {timeFormat.format(slot)}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
            ) : null}

            {type === 'pickup' && guest ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label={t('cart.yourName')} error={errors.guestName} required>
                  <Input value={name} autoComplete="given-name" maxLength={80} onChange={(e) => setName(e.target.value)} />
                </FormField>
                <FormField label={t('cart.yourPhone')} error={errors.guestPhone} hint={t('ordering.checkout.phoneHint')} required>
                  <Input
                    value={phone}
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    dir="ltr"
                    placeholder="+216 22 123 456"
                    onChange={(e) => setPhone(e.target.value)}
                  />
                </FormField>
              </div>
            ) : user ? (
              <p className="text-sm text-muted-foreground">{t('ordering.checkout.signedInAs', { name: user.name })}</p>
            ) : null}

            <fieldset>
              <legend className="mb-2 text-sm font-semibold">{t('cart.payment')}</legend>
              <div className="grid gap-2">
                {(
                  [
                    ['cash', Banknote, t('cart.payCash')],
                    ['konnect', CreditCard, t('cart.payKonnect')],
                  ] as const
                ).map(([value, Icon, label]) => (
                  <label
                    key={value}
                    className={cn(
                      'tap-target flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 text-sm font-medium',
                      payment === value ? 'border-[var(--venue)] bg-[var(--venue-soft)]' : 'border-border',
                    )}
                  >
                    <input
                      type="radio"
                      name="payment"
                      className="size-4 accent-[var(--venue)]"
                      checked={payment === value}
                      onChange={() => setPayment(value)}
                    />
                    <Icon className="size-4" aria-hidden />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>

            <FormField label={t('cart.orderNote')}>
              <Textarea value={note} rows={2} maxLength={500} onChange={(e) => setNote(e.target.value)} />
            </FormField>

            {venue.taxServiceNote ? <p className="text-xs text-muted-foreground">{venue.taxServiceNote}</p> : null}

            <div className="sticky bottom-0 -mx-5 -mb-5 space-y-2 border-t bg-card p-4">
              {belowMin ? (
                <p className="text-center text-sm font-medium text-destructive" role="status">
                  {t('cart.minOrder', { amount: money(venue.minOrderMillimes, locale) })}
                </p>
              ) : null}
              <Button
                type="button"
                size="xl"
                className="w-full bg-[var(--venue)] text-[var(--venue-fg)] hover:opacity-90"
                loading={submitting}
                disabled={submitting || belowMin}
                onClick={place}
                data-testid="place-order"
              >
                {submitting ? t('cart.placing') : t('cart.placeOrder')} ·{' '}
                <span className="ltr-nums">{money(cart.totalMillimes, locale)}</span>
              </Button>
              <p className="text-center text-xs text-muted-foreground">{t('ordering.checkout.priceNote')}</p>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
