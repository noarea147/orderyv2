'use client';

import { ALLERGEN_LABELS, ITEM_TAG_LABELS, optionGroupName, type Locale, type MenuItemDto } from '@tawla/shared';
import {
  Badge,
  Button,
  Label,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  Textarea,
  cn,
} from '@tawla/ui';
import { Minus, Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Image from 'next/image';
import { useEffect, useId, useMemo, useState } from 'react';
import type { CartLine } from './store';
import { itemDescription, itemName, money, optionGroups, optionName, variantName } from './types';

interface Props {
  item: MenuItemDto | null;
  /** Why the item cannot be added (sold out, menu window, ordering off); null = orderable. */
  blockedReason: string | null;
  onClose: () => void;
  onAdd: (line: Omit<CartLine, 'key'>) => void;
}

export function ItemSheet({ item, blockedReason, onClose, onAdd }: Props) {
  const locale = useLocale() as Locale;
  const t = useTranslations();
  const noteId = useId();
  const [variantId, setVariantId] = useState<string | null>(null);
  const [optionIds, setOptionIds] = useState<string[]>([]);
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState('');

  useEffect(() => {
    setVariantId(item?.variants[0]?.id ?? null);
    setOptionIds([]);
    setQty(1);
    setNote('');
  }, [item?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const groups = useMemo(() => (item ? optionGroups(item.options) : []), [item]);
  if (!item) return null;

  const variant = item.variants.find((v) => v.id === variantId) ?? null;
  const chosen = item.options.filter((o) => optionIds.includes(o.id));
  const unit = (variant?.priceMillimes ?? item.priceMillimes) + chosen.reduce((n, o) => n + o.extraMillimes, 0);

  const toggleOption = (groupName: string, max: number, id: string) => {
    setOptionIds((current) => {
      if (current.includes(id)) return current.filter((x) => x !== id);
      const inGroup = item.options.filter((o) => o.group === groupName).map((o) => o.id);
      const selected = current.filter((x) => inGroup.includes(x));
      // Single-choice groups behave like radios; multi-choice groups stop at their limit.
      if (max === 1) return [...current.filter((x) => !inGroup.includes(x)), id];
      if (selected.length >= max) return current;
      return [...current, id];
    });
  };

  const add = () => {
    const detail = [variant ? variantName(variant, locale) : null, ...chosen.map((o) => optionName(o, locale))]
      .filter(Boolean)
      .join(' · ');
    onAdd({
      itemId: item.id,
      variantId: variant?.id ?? null,
      optionIds: [...optionIds].sort(),
      qty,
      note: note.trim() || null,
      name: itemName(item, locale),
      detail,
      unitMillimes: unit,
    });
  };

  const description = itemDescription(item, locale);

  return (
    <Sheet open={item !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="bottom" closeLabel={t('common.close')} className="mx-auto max-w-xl gap-0 p-0">
        {item.photo ? (
          <div className="relative aspect-[16/9] w-full overflow-hidden rounded-t-2xl bg-muted">
            <Image src={item.photo.full} alt="" fill sizes="(max-width: 640px) 100vw, 576px" className="object-cover" />
          </div>
        ) : null}
        <div className="space-y-5 p-5">
          <SheetHeader className="space-y-1 text-start">
            <SheetTitle className="text-xl">{itemName(item, locale)}</SheetTitle>
            {description ? <SheetDescription>{description}</SheetDescription> : null}
            {item.tags.length > 0 || item.allergens.length > 0 ? (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {item.tags.map((tag) => (
                  <Badge key={tag} variant="secondary">
                    {ITEM_TAG_LABELS[tag][locale]}
                  </Badge>
                ))}
                {item.allergens.length > 0 ? (
                  <span className="text-xs text-muted-foreground">
                    {t('menu.allergens')}: {item.allergens.map((a) => ALLERGEN_LABELS[a][locale]).join(', ')}
                  </span>
                ) : null}
              </div>
            ) : null}
          </SheetHeader>

          {item.variants.length > 0 ? (
            <fieldset className="space-y-2">
              <legend className="mb-2 text-sm font-semibold">
                {t('menu.variants')} <span className="text-xs font-normal text-muted-foreground">· {t('ordering.qr.required')}</span>
              </legend>
              {item.variants.map((v) => (
                <label
                  key={v.id}
                  className={cn(
                    'tap-target flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-4 py-3',
                    variantId === v.id ? 'border-[var(--venue)] bg-[var(--venue-soft)]' : 'border-border',
                  )}
                >
                  <span className="flex items-center gap-3">
                    <input
                      type="radio"
                      name={`variant-${item.id}`}
                      className="size-4 accent-[var(--venue)]"
                      checked={variantId === v.id}
                      onChange={() => setVariantId(v.id)}
                    />
                    {variantName(v, locale)}
                  </span>
                  <span className="ltr-nums text-sm font-medium">{money(v.priceMillimes, locale)}</span>
                </label>
              ))}
            </fieldset>
          ) : null}

          {groups.map((group) => {
            const selectedCount = group.options.filter((o) => optionIds.includes(o.id)).length;
            return (
              <fieldset key={group.group} className="space-y-2">
                <legend className="mb-2 text-sm font-semibold">
                  {optionGroupName(group.options[0] ?? group, locale)}{' '}
                  <span className="text-xs font-normal text-muted-foreground">
                    · {t('menu.chooseUpTo', { count: group.max })}
                  </span>
                </legend>
                {group.options.map((o) => {
                  const checked = optionIds.includes(o.id);
                  const disabled = !checked && group.max > 1 && selectedCount >= group.max;
                  return (
                    <label
                      key={o.id}
                      className={cn(
                        'tap-target flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-4 py-3',
                        checked ? 'border-[var(--venue)] bg-[var(--venue-soft)]' : 'border-border',
                        disabled && 'cursor-not-allowed opacity-50',
                      )}
                    >
                      <span className="flex items-center gap-3">
                        <input
                          type={group.max === 1 ? 'radio' : 'checkbox'}
                          name={`opt-${item.id}-${group.group}`}
                          className="size-4 accent-[var(--venue)]"
                          checked={checked}
                          disabled={disabled}
                          onChange={() => toggleOption(group.group, group.max, o.id)}
                          onClick={(e) => {
                            // Let customers un-pick a single-choice option.
                            if (group.max === 1 && checked) {
                              e.preventDefault();
                              setOptionIds((c) => c.filter((x) => x !== o.id));
                            }
                          }}
                        />
                        {optionName(o, locale)}
                      </span>
                      {o.extraMillimes > 0 ? (
                        <span className="ltr-nums text-sm text-muted-foreground">+{money(o.extraMillimes, locale)}</span>
                      ) : null}
                    </label>
                  );
                })}
              </fieldset>
            );
          })}

          {blockedReason ? null : (
            <div className="space-y-2">
              <Label htmlFor={noteId}>{t('cart.itemNote')}</Label>
              <Textarea
                id={noteId}
                value={note}
                maxLength={200}
                rows={2}
                placeholder={t('ordering.qr.notePlaceholder')}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
          )}
        </div>

        <SheetFooter className="sticky bottom-0 border-t bg-card p-4">
          {blockedReason ? (
            <p className="w-full rounded-xl bg-muted px-4 py-3 text-center text-sm font-medium text-muted-foreground">
              {blockedReason}
            </p>
          ) : (
            <div className="flex w-full items-center gap-3">
              <div className="flex items-center rounded-xl border" role="group" aria-label={t('ordering.qr.quantity')}>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t('ordering.qr.decrease')}
                  disabled={qty <= 1}
                  onClick={() => setQty((q) => Math.max(1, q - 1))}
                >
                  <Minus aria-hidden />
                </Button>
                <span className="ltr-nums w-8 text-center font-semibold" aria-live="polite">
                  {qty}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t('ordering.qr.increase')}
                  disabled={qty >= 20}
                  onClick={() => setQty((q) => Math.min(20, q + 1))}
                >
                  <Plus aria-hidden />
                </Button>
              </div>
              <Button
                type="button"
                size="lg"
                className="flex-1 bg-[var(--venue)] text-[var(--venue-fg)] hover:opacity-90"
                disabled={item.variants.length > 0 && !variant}
                onClick={add}
                data-testid="add-to-cart"
              >
                {t('menu.addToOrder')} · <span className="ltr-nums">{money(unit * qty, locale)}</span>
              </Button>
            </div>
          )}
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
