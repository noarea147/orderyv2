'use client';

import { formatTND, type Locale } from '@ordery/shared';
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FormError,
  FormField,
  Input,
  MoneyInput,
  NativeSelect,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
} from '@ordery/ui';
import { AlertTriangle, ArrowRight } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { useErrorMessage } from '@/components/dashboard/hooks';
import type { BulkPriceResult, MenuDto } from '@/components/dashboard/types';
import { api } from '@/lib/api-client';

export interface BulkPriceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  venueId: string;
  menu: MenuDto;
  /** Items pre-selected in the editor (all items of the menu when empty). */
  selected: string[];
  onApplied: (result: BulkPriceResult) => void;
}

/** Bulk price update (spec §6.2): +X % or +X DT, rounding to 100 / 500 millimes, preview, apply. */
export function BulkPriceDialog({ open, onOpenChange, venueId, menu, selected, onApplied }: BulkPriceDialogProps) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const locale = useLocale() as Locale;
  const errorMessage = useErrorMessage();
  const allIds = menu.sections.flatMap((s) => s.items.map((i) => i.id));
  const [ids, setIds] = useState<string[]>(selected.length > 0 ? selected : allIds);
  const [mode, setMode] = useState<'percent' | 'amount'>('percent');
  const [percent, setPercent] = useState('10');
  const [amount, setAmount] = useState<number | null>(500);
  const [decrease, setDecrease] = useState(false);
  const [roundTo, setRoundTo] = useState<'none' | '100' | '500'>('100');
  const [includeVariants, setIncludeVariants] = useState(true);
  const [preview, setPreview] = useState<BulkPriceResult | null>(null);
  const [busy, setBusy] = useState<'preview' | 'apply' | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Mounted only while open (the parent renders it conditionally), so the initial state is fresh each time.
  // Any change to the inputs invalidates the preview.
  useEffect(() => setPreview(null), [ids, mode, percent, amount, decrease, roundTo, includeVariants]);

  const percentValue = Number.parseFloat(percent.replace(',', '.'));
  const value = mode === 'percent' ? (decrease ? -1 : 1) * percentValue : (decrease ? -1 : 1) * (amount ?? 0);
  const valid = ids.length > 0 && Number.isFinite(value) && value !== 0 && (mode === 'amount' || (percentValue > 0 && percentValue <= (decrease ? 90 : 500)));

  function body(previewOnly: boolean) {
    return {
      itemIds: ids,
      includeVariants,
      mode,
      value: mode === 'percent' ? Math.round(value * 100) / 100 : value,
      roundTo: roundTo === 'none' ? null : Number(roundTo),
      preview: previewOnly,
    };
  }

  async function run(previewOnly: boolean) {
    setBusy(previewOnly ? 'preview' : 'apply');
    setError(null);
    try {
      const result = await api.post<BulkPriceResult>(
        previewOnly ? `/biz/venues/${venueId}/bulk-price/preview` : `/biz/venues/${venueId}/bulk-price`,
        body(previewOnly),
      );
      if (previewOnly) setPreview(result);
      else {
        toast.success(t('menuUi.bulkApplied', { count: result.changed }));
        onApplied(result);
        onOpenChange(false);
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  const toggleSection = (sectionIds: string[], on: boolean) =>
    setIds((current) => (on ? [...new Set([...current, ...sectionIds])] : current.filter((id) => !sectionIds.includes(id))));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('menuEditor.bulkTitle')}</DialogTitle>
          <DialogDescription>{t('menuUi.bulkHint')}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-5 md:grid-cols-2">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold">{t('menuEditor.bulkSelect')}</p>
              <Badge variant="secondary">{tc('selected', { count: ids.length })}</Badge>
            </div>
            <div className="max-h-72 space-y-3 overflow-auto rounded-xl border p-3">
              {menu.sections.map((section) => {
                const sectionIds = section.items.map((i) => i.id);
                const all = sectionIds.length > 0 && sectionIds.every((id) => ids.includes(id));
                return (
                  <div key={section.id} className="space-y-1">
                    <label className="flex min-h-9 items-center gap-2 font-semibold">
                      <Checkbox checked={all} onCheckedChange={(v) => toggleSection(sectionIds, v === true)} />
                      {section.name.fr}
                    </label>
                    {section.items.map((item) => (
                      <label key={item.id} className="flex min-h-9 items-center gap-2 ps-6 text-sm">
                        <Checkbox
                          checked={ids.includes(item.id)}
                          onCheckedChange={(v) =>
                            setIds((current) => (v === true ? [...current, item.id] : current.filter((id) => id !== item.id)))
                          }
                        />
                        <span className="flex-1">{item.name.fr}</span>
                        <span className="ltr-nums text-muted-foreground">{formatTND(item.priceMillimes, locale)}</span>
                      </label>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="space-y-4">
            <div role="radiogroup" aria-label={t('menuUi.bulkDirection')} className="grid grid-cols-2 gap-2">
              {[false, true].map((down) => (
                <button
                  key={String(down)}
                  type="button"
                  role="radio"
                  aria-checked={decrease === down}
                  onClick={() => setDecrease(down)}
                  className={`min-h-11 rounded-lg border-2 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${decrease === down ? 'border-primary bg-primary/5' : 'border-input'}`}
                >
                  {down ? t('menuUi.decrease') : t('menuUi.increase')}
                </button>
              ))}
            </div>
            <FormField label={t('menuUi.bulkMode')}>
              <NativeSelect value={mode} onChange={(e) => setMode(e.target.value as 'percent' | 'amount')}>
                <option value="percent">{t('menuEditor.bulkPercent')}</option>
                <option value="amount">{t('menuEditor.bulkAmount')}</option>
              </NativeSelect>
            </FormField>
            {mode === 'percent' ? (
              <FormField label={t('menuUi.percentValue')}>
                <Input type="number" min={0.5} max={500} step={0.5} inputMode="decimal" className="ltr-nums" value={percent} onChange={(e) => setPercent(e.target.value)} />
              </FormField>
            ) : (
              <FormField label={t('menuUi.amountValue')}>
                <MoneyInput value={amount} onValueChange={setAmount} />
              </FormField>
            )}
            <FormField label={t('menuEditor.bulkRound')}>
              <NativeSelect value={roundTo} onChange={(e) => setRoundTo(e.target.value as 'none' | '100' | '500')}>
                <option value="none">{t('menuEditor.bulkRoundNone')}</option>
                <option value="100">{t('menuEditor.bulkRound100')}</option>
                <option value="500">{t('menuEditor.bulkRound500')}</option>
              </NativeSelect>
            </FormField>
            <label className="flex min-h-10 items-center gap-2 text-sm">
              <Checkbox checked={includeVariants} onCheckedChange={(v) => setIncludeVariants(v === true)} />
              {t('menuUi.includeVariants')}
            </label>
          </div>
        </div>

        {preview ? (
          <div className="space-y-3">
            {preview.physicalMenusAffected > 0 ? (
              <p role="status" className="flex items-center gap-2 rounded-xl border border-warning bg-warning/10 p-3 text-sm font-semibold">
                <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
                {t('menuUi.bulkPhysicalWarning', { count: preview.physicalMenusAffected })}
              </p>
            ) : null}
            <div className="max-h-72 overflow-auto rounded-xl border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{tc('name')}</TableHead>
                    <TableHead className="text-end">{t('menuEditor.bulkOld')}</TableHead>
                    <TableHead className="w-6" />
                    <TableHead>{t('menuEditor.bulkNew')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {preview.rows.map((row) => (
                    <TableRow key={`${row.itemId}-${row.variantId ?? ''}`} className={row.oldMillimes === row.newMillimes ? 'opacity-50' : undefined}>
                      <TableCell>{row.name}</TableCell>
                      <TableCell className="ltr-nums text-end text-muted-foreground">{formatTND(row.oldMillimes, locale)}</TableCell>
                      <TableCell>
                        <ArrowRight className="size-4 rtl-flip" aria-hidden="true" />
                      </TableCell>
                      <TableCell className="ltr-nums font-semibold">{formatTND(row.newMillimes, locale)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        ) : null}

        <FormError>{error}</FormError>
        <DialogFooter className="flex-wrap gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {tc('cancel')}
          </Button>
          <Button variant="soft" disabled={!valid} loading={busy === 'preview'} onClick={() => void run(true)}>
            {t('menuEditor.bulkPreview')}
          </Button>
          <Button disabled={!valid || !preview || preview.changed === 0} loading={busy === 'apply'} onClick={() => void run(false)}>
            {t('menuEditor.bulkApply', { count: preview?.changed ?? 0 })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
