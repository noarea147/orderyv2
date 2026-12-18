'use client';

import {
  GOVERNORATES,
  shippingAddressSchema,
  type Locale,
  type PaymentDto,
  type ShippingAddress,
} from '@ordery/shared';
import { Button, FormField, Input, NativeSelect, Textarea, cn, toast } from '@ordery/ui';
import { CreditCard, Truck } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { useErrorMessage } from '@/components/dashboard/hooks';
import { api, isApiClientError } from '@/lib/api-client';
import { money } from './format';

type Method = 'konnect' | 'cash';

interface Payable {
  id: string;
  priceMillimes: number;
  shippingAddress: ShippingAddress | null;
}

/** Shipping address + payment method of a physical menu (or refill kit). */
export function ShippingPayForm({
  order,
  onPaid,
  endpoint,
  submitLabel,
}: {
  order: Payable;
  onPaid: (payment: PaymentDto, method: Method) => Promise<void> | void;
  /** Defaults to `/biz/physical-menu/:id/pay`. */
  endpoint?: string;
  submitLabel?: (amount: string, method: Method) => string;
}) {
  const td = useTranslations('physicalMenu.detail');
  const t = useTranslations('physicalMenu');
  const locale = useLocale() as Locale;
  const errorMessage = useErrorMessage();
  const initial = order.shippingAddress;
  const [form, setForm] = useState({
    recipientName: initial?.recipientName ?? '',
    governorate: initial?.governorate ?? 'tunis',
    city: initial?.city ?? '',
    address: initial?.address ?? '',
    postalCode: initial?.postalCode ?? '',
    phone: initial?.phone ?? '',
    note: initial?.note ?? '',
  });
  const [method, setMethod] = useState<Method>('konnect');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [key]: value }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = shippingAddressSchema.safeParse({
      ...form,
      postalCode: form.postalCode.trim() || null,
      note: form.note.trim() || null,
    });
    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? '');
        if (!fieldErrors[key]) fieldErrors[key] = td('invalidField');
      }
      setErrors(fieldErrors);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const res = await api.post<{ payment: PaymentDto }>(endpoint ?? `/biz/physical-menu/${order.id}/pay`, {
        shippingAddress: parsed.data,
        paymentMethod: method,
      });
      await onPaid(res.payment, method);
    } catch (error) {
      if (isApiClientError(error) && error.fieldErrors) {
        const fe: Record<string, string> = {};
        for (const key of Object.keys(error.fieldErrors)) fe[key.replace('shippingAddress.', '')] = td('invalidField');
        setErrors(fe);
      }
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  const amount = money(order.priceMillimes, locale);
  const govName = (g: (typeof GOVERNORATES)[number]) => (locale === 'ar' ? g.nameAr : locale === 'en' ? g.nameEn : g.nameFr);
  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-5" noValidate>
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold">{t('shippingAddress')}</legend>
        <FormField label={td('recipient')} error={errors.recipientName} required>
          <Input value={form.recipientName} onChange={(e) => set('recipientName')(e.target.value)} autoComplete="name" />
        </FormField>
        <FormField label={td('phone')} error={errors.phone} required hint="+216 XX XXX XXX">
          <Input value={form.phone} onChange={(e) => set('phone')(e.target.value)} inputMode="tel" autoComplete="tel" dir="ltr" />
        </FormField>
        <FormField label={td('governorate')} error={errors.governorate} required>
          <NativeSelect value={form.governorate} onChange={(e) => set('governorate')(e.target.value)}>
            {GOVERNORATES.map((g) => (
              <option key={g.code} value={g.code}>
                {govName(g)}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField label={td('city')} error={errors.city} required>
          <Input value={form.city} onChange={(e) => set('city')(e.target.value)} autoComplete="address-level2" />
        </FormField>
        <FormField label={td('address')} error={errors.address} required className="sm:col-span-2">
          <Input value={form.address} onChange={(e) => set('address')(e.target.value)} autoComplete="street-address" />
        </FormField>
        <FormField label={td('postalCode')} error={errors.postalCode}>
          <Input value={form.postalCode} onChange={(e) => set('postalCode')(e.target.value)} inputMode="numeric" maxLength={4} dir="ltr" />
        </FormField>
        <FormField label={td('note')} error={errors.note}>
          <Textarea value={form.note} onChange={(e) => set('note')(e.target.value)} rows={2} maxLength={300} />
        </FormField>
      </fieldset>
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold">{td('paymentMethod')}</legend>
        {(
          [
            ['konnect', t('payKonnect'), td('konnectHint'), CreditCard],
            ['cash', t('payCod'), td('codHint'), Truck],
          ] as const
        ).map(([value, label, hint, Icon]) => (
          <label
            key={value}
            className={cn(
              'flex cursor-pointer items-start gap-3 rounded-xl border-2 p-3',
              method === value ? 'border-primary bg-primary/5' : 'border-border',
            )}
          >
            <input
              type="radio"
              name="pm-pay"
              checked={method === value}
              onChange={() => setMethod(value)}
              className="mt-1 size-4 accent-[hsl(var(--primary))]"
            />
            <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
            <span>
              <span className="font-semibold">{label}</span>
              <span className="block text-xs text-muted-foreground">{hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <Button type="submit" size="lg" loading={busy}>
        {submitLabel ? submitLabel(amount, method) : method === 'konnect' ? td('payNow', { amount }) : td('confirmCod', { amount })}
      </Button>
    </form>
  );
}
