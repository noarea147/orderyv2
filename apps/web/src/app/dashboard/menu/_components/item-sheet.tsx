'use client';

import { useQuery } from '@tanstack/react-query';
import {
  ALLERGENS,
  ALLERGEN_LABELS,
  ITEM_TAGS,
  ITEM_TAG_LABELS,
  formatTND,
  labelOf,
  type Locale,
} from '@ordery/shared';
import {
  Button,
  FormError,
  FormField,
  Input,
  MoneyInput,
  NativeSelect,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  Switch,
  Textarea,
  toast,
} from '@ordery/ui';
import { History, Plus, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { ConfirmDialog } from '@/components/dashboard/confirm-dialog';
import { dashKeys, useErrorMessage } from '@/components/dashboard/hooks';
import { ImageUpload } from '@/components/dashboard/image-upload';
import { ToggleChips } from '@/components/dashboard/toggle-chips';
import type { ImageVariants, ItemDto, MenuDto, PriceHistoryRow } from '@/components/dashboard/types';
import { api } from '@/lib/api-client';

interface VariantRow {
  id?: string;
  name: string;
  nameAr: string;
  nameEn: string;
  priceMillimes: number | null;
}
interface OptionRow {
  id?: string;
  group: string;
  groupAr: string;
  groupEn: string;
  name: string;
  nameAr: string;
  nameEn: string;
  extraMillimes: number | null;
  maxSelectable: number;
}

interface FormState {
  sectionId: string;
  name: { fr: string; ar: string; en: string };
  description: { fr: string; ar: string; en: string };
  priceMillimes: number | null;
  photo: ImageVariants | null;
  tags: string[];
  allergens: string[];
  available: boolean;
  variants: VariantRow[];
  options: OptionRow[];
}

function initialState(item: ItemDto | null, sectionId: string): FormState {
  return {
    sectionId: item?.sectionId ?? sectionId,
    name: { fr: item?.name.fr ?? '', ar: item?.name.ar ?? '', en: item?.name.en ?? '' },
    description: {
      fr: item?.description?.fr ?? '',
      ar: item?.description?.ar ?? '',
      en: item?.description?.en ?? '',
    },
    priceMillimes: item?.priceMillimes ?? null,
    photo: item?.photo ?? null,
    tags: item?.tags ?? [],
    allergens: item?.allergens ?? [],
    available: item?.available ?? true,
    variants: (item?.variants ?? []).map((v) => ({
      id: v.id,
      name: v.name,
      nameAr: v.nameAr ?? '',
      nameEn: v.nameEn ?? '',
      priceMillimes: v.priceMillimes,
    })),
    options: (item?.options ?? []).map((o) => ({
      id: o.id,
      group: o.group,
      groupAr: o.groupAr ?? '',
      groupEn: o.groupEn ?? '',
      name: o.name,
      nameAr: o.nameAr ?? '',
      nameEn: o.nameEn ?? '',
      extraMillimes: o.extraMillimes,
      maxSelectable: o.maxSelectable,
    })),
  };
}

const orNull = (s: string) => s.trim() || null;

export interface ItemSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Item being edited; `null` creates a new item in `sectionId`. */
  item: ItemDto | null;
  sectionId: string;
  menu: MenuDto;
  canEdit: boolean;
  onSaved: (item: ItemDto, priceChanged: boolean) => void;
  onDeleted: (itemId: string) => void;
}

/** Item editor: names / descriptions in 3 languages, price, photo, tags, allergens, sizes, options, history. */
export function ItemSheet({ open, onOpenChange, item, sectionId, menu, canEdit, onSaved, onDeleted }: ItemSheetProps) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const te = useTranslations('errors');
  const locale = useLocale() as Locale;
  const errorMessage = useErrorMessage();
  const [state, setState] = useState<FormState>(() => initialState(item, sectionId));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const history = useQuery({
    queryKey: dashKeys.priceHistory(item?.id ?? 'new'),
    queryFn: () => api.get<{ items: PriceHistoryRow[] }>(`/biz/items/${item?.id}/price-history`).then((r) => r.items),
    enabled: open && Boolean(item) && canEdit,
  });

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setState((s) => ({ ...s, [key]: value }));
  const groups = [...new Set(state.options.map((o) => o.group.trim()).filter(Boolean))];

  async function submit(e: FormEvent) {
    e.preventDefault();
    const found: Record<string, string> = {};
    if (!state.name.fr.trim()) found.name = te('required');
    if (state.priceMillimes === null) found.price = te('invalidPrice');
    state.variants.forEach((v, i) => {
      if (!v.name.trim() || v.priceMillimes === null) found[`variant${i}`] = te('required');
    });
    state.options.forEach((o, i) => {
      if (!o.group.trim() || !o.name.trim()) found[`option${i}`] = te('required');
    });
    setErrors(found);
    if (Object.keys(found).length > 0) {
      setFormError(te('validation'));
      return;
    }
    // Options of one group share the group's max selectable (the API keeps the highest value).
    const groupMax = new Map<string, number>();
    for (const o of state.options) groupMax.set(o.group.trim(), Math.max(groupMax.get(o.group.trim()) ?? 1, o.maxSelectable));
    const groupNames = new Map<string, { ar: string; en: string }>();
    for (const o of state.options) {
      const key = o.group.trim();
      const known = groupNames.get(key);
      groupNames.set(key, { ar: known?.ar || o.groupAr.trim(), en: known?.en || o.groupEn.trim() });
    }
    const body = {
      sectionId: state.sectionId,
      name: { fr: state.name.fr.trim(), ar: orNull(state.name.ar), en: orNull(state.name.en) },
      description:
        state.description.fr.trim() || state.description.ar.trim() || state.description.en.trim()
          ? { fr: orNull(state.description.fr), ar: orNull(state.description.ar), en: orNull(state.description.en) }
          : null,
      priceMillimes: state.priceMillimes ?? 0,
      photo: state.photo,
      tags: state.tags,
      allergens: state.allergens,
      available: state.available,
      variants: state.variants.map((v) => ({
        ...(v.id ? { id: v.id } : {}),
        name: v.name.trim(),
        nameAr: orNull(v.nameAr),
        nameEn: orNull(v.nameEn),
        priceMillimes: v.priceMillimes ?? 0,
      })),
      options: state.options.map((o) => ({
        ...(o.id ? { id: o.id } : {}),
        group: o.group.trim(),
        // Group translations are shared by the whole group (a new option joins its group's names).
        groupAr: orNull(groupNames.get(o.group.trim())?.ar ?? ''),
        groupEn: orNull(groupNames.get(o.group.trim())?.en ?? ''),
        name: o.name.trim(),
        nameAr: orNull(o.nameAr),
        nameEn: orNull(o.nameEn),
        extraMillimes: o.extraMillimes ?? 0,
        maxSelectable: groupMax.get(o.group.trim()) ?? 1,
      })),
    };
    setSaving(true);
    setFormError(null);
    try {
      const saved = item
        ? await api.patch<ItemDto>(`/biz/items/${item.id}`, body)
        : await api.post<ItemDto>('/biz/items', body);
      const priceChanged =
        Boolean(item) &&
        (item?.priceMillimes !== saved.priceMillimes ||
          saved.variants.some((v) => item?.variants.find((old) => old.id === v.id)?.priceMillimes !== v.priceMillimes));
      toast.success(tc('saved'));
      onSaved(saved, priceChanged);
      onOpenChange(false);
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!item) return;
    setDeleting(true);
    try {
      await api.delete(`/biz/items/${item.id}`);
      onDeleted(item.id);
      setConfirmDelete(false);
      onOpenChange(false);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="end" className="w-full overflow-y-auto sm:max-w-xl" closeLabel={tc('close')}>
        <SheetHeader>
          <SheetTitle>{item ? item.name.fr : t('menuEditor.addItem')}</SheetTitle>
          <SheetDescription>{t('menuUi.itemSheetHint')}</SheetDescription>
        </SheetHeader>
        <form onSubmit={submit} className="space-y-5 py-4" noValidate>
          <fieldset disabled={!canEdit} className="space-y-5">
            <FormField label={`${t('menuEditor.itemName')} (${tc('languages.fr')})`} required error={errors.name}>
              <Input value={state.name.fr} maxLength={120} onChange={(e) => set('name', { ...state.name, fr: e.target.value })} />
            </FormField>
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label={`${t('menuEditor.itemName')} (${tc('languages.ar')})`} optionalLabel={tc('optional')}>
                <Input dir="rtl" lang="ar" value={state.name.ar} maxLength={120} onChange={(e) => set('name', { ...state.name, ar: e.target.value })} />
              </FormField>
              <FormField label={`${t('menuEditor.itemName')} (${tc('languages.en')})`} optionalLabel={tc('optional')}>
                <Input dir="ltr" lang="en" value={state.name.en} maxLength={120} onChange={(e) => set('name', { ...state.name, en: e.target.value })} />
              </FormField>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label={tc('price')} required error={errors.price} hint={state.variants.length > 0 ? t('menuUi.basePriceHint') : undefined}>
                <MoneyInput value={state.priceMillimes} onValueChange={(v) => set('priceMillimes', v)} placeholder={t('menuEditor.pricePlaceholder')} />
              </FormField>
              <FormField label={t('menuUi.section')}>
                <NativeSelect value={state.sectionId} onChange={(e) => set('sectionId', e.target.value)}>
                  {menu.sections.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name.fr}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
            </div>
            <div className="flex min-h-11 items-center justify-between gap-3 rounded-xl border px-3">
              <span className="text-sm font-semibold">{t('menuEditor.available')}</span>
              <Switch checked={state.available} onCheckedChange={(v) => set('available', v)} aria-label={t('menuEditor.available')} />
            </div>
            <ImageUpload kind="item" label={t('menuEditor.photo')} aspect="aspect-[4/3]" value={state.photo} onChange={(v) => set('photo', v)} />
            <div className="space-y-2">
              <p className="text-sm font-semibold">{t('menuEditor.itemDescription')}</p>
              {(['fr', 'ar', 'en'] as const).map((lang) => (
                <FormField key={lang} label={tc(`languages.${lang}`)} className="gap-1">
                  <Textarea
                    rows={2}
                    dir={lang === 'ar' ? 'rtl' : 'ltr'}
                    lang={lang}
                    maxLength={600}
                    value={state.description[lang]}
                    onChange={(e) => set('description', { ...state.description, [lang]: e.target.value })}
                  />
                </FormField>
              ))}
            </div>
            <div className="space-y-2">
              <p className="text-sm font-semibold">{t('menuEditor.tags')}</p>
              <ToggleChips
                label={t('menuEditor.tags')}
                options={ITEM_TAGS.map((tag) => ({ value: tag, label: labelOf(ITEM_TAG_LABELS[tag], locale) }))}
                value={state.tags}
                max={5}
                onChange={(v) => set('tags', v)}
              />
            </div>
            <div className="space-y-2">
              <p className="text-sm font-semibold">{t('menuEditor.allergens')}</p>
              <ToggleChips
                label={t('menuEditor.allergens')}
                options={ALLERGENS.map((a) => ({ value: a, label: labelOf(ALLERGEN_LABELS[a], locale) }))}
                value={state.allergens}
                onChange={(v) => set('allergens', v)}
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold">{t('menuUi.variants')}</p>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={state.variants.length >= 10}
                  onClick={() => set('variants', [...state.variants, { name: '', nameAr: '', nameEn: '', priceMillimes: state.priceMillimes }])}
                >
                  <Plus aria-hidden="true" />
                  {t('menuEditor.addVariant')}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">{t('menuUi.variantsHint')}</p>
              {state.variants.map((v, i) => (
                <div key={v.id ?? `new-${i}`} className="grid grid-cols-[1fr_1fr_8rem_auto] items-end gap-2">
                  <FormField label={t('menuUi.variantName')} error={errors[`variant${i}`]} className="gap-1">
                    <Input value={v.name} maxLength={60} placeholder={t('menuUi.variantPlaceholder')} onChange={(e) => set('variants', state.variants.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                  </FormField>
                  <FormField label={tc('languages.ar')} className="gap-1">
                    <Input dir="rtl" lang="ar" value={v.nameAr} maxLength={60} onChange={(e) => set('variants', state.variants.map((x, j) => (j === i ? { ...x, nameAr: e.target.value } : x)))} />
                  </FormField>
                  <FormField label={tc('price')} className="gap-1">
                    <MoneyInput value={v.priceMillimes} onValueChange={(p) => set('variants', state.variants.map((x, j) => (j === i ? { ...x, priceMillimes: p } : x)))} />
                  </FormField>
                  <Button type="button" variant="ghost" size="icon" aria-label={tc('delete')} onClick={() => set('variants', state.variants.filter((_, j) => j !== i))}>
                    <Trash2 aria-hidden="true" />
                  </Button>
                </div>
              ))}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold">{t('menuUi.options')}</p>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={state.options.length >= 40}
                  onClick={() =>
                    set('options', [
                      ...state.options,
                      { group: groups[groups.length - 1] ?? '', groupAr: '', groupEn: '', name: '', nameAr: '', nameEn: '', extraMillimes: 0, maxSelectable: 1 },
                    ])
                  }
                >
                  <Plus aria-hidden="true" />
                  {t('menuEditor.addOption')}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">{t('menuUi.optionsHint')}</p>
              <datalist id="option-groups">
                {groups.map((g) => (
                  <option key={g} value={g} />
                ))}
              </datalist>
              {state.options.map((o, i) => (
                <div key={o.id ?? `new-${i}`} className="grid grid-cols-2 items-end gap-2 rounded-xl border p-2 sm:grid-cols-[1fr_1fr_7rem_5rem_auto]">
                  <FormField label={t('menuEditor.optionGroup')} error={errors[`option${i}`]} className="gap-1">
                    <Input list="option-groups" value={o.group} maxLength={60} onChange={(e) => set('options', state.options.map((x, j) => (j === i ? { ...x, group: e.target.value } : x)))} />
                  </FormField>
                  <FormField label={t('menuEditor.optionName')} className="gap-1">
                    <Input value={o.name} maxLength={60} onChange={(e) => set('options', state.options.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                  </FormField>
                  <FormField label={t('menuEditor.optionExtra')} className="gap-1">
                    <MoneyInput value={o.extraMillimes} onValueChange={(p) => set('options', state.options.map((x, j) => (j === i ? { ...x, extraMillimes: p } : x)))} />
                  </FormField>
                  <FormField label={t('menuEditor.maxSelectable')} className="gap-1">
                    <Input
                      type="number"
                      min={1}
                      max={10}
                      className="ltr-nums"
                      value={o.maxSelectable}
                      onChange={(e) => {
                        const n = Math.min(10, Math.max(1, Number.parseInt(e.target.value, 10) || 1));
                        // Max selectable applies to the whole group.
                        set('options', state.options.map((x) => (x.group.trim() === o.group.trim() ? { ...x, maxSelectable: n } : x)));
                      }}
                    />
                  </FormField>
                  <Button type="button" variant="ghost" size="icon" aria-label={tc('delete')} onClick={() => set('options', state.options.filter((_, j) => j !== i))}>
                    <Trash2 aria-hidden="true" />
                  </Button>
                </div>
              ))}
            </div>
          </fieldset>

          {item && canEdit ? (
            <div className="space-y-2">
              <p className="flex items-center gap-2 text-sm font-semibold">
                <History className="size-4" aria-hidden="true" />
                {t('menuEditor.priceHistory')}
              </p>
              {history.data && history.data.length > 0 ? (
                <ul className="max-h-48 divide-y overflow-auto rounded-xl border text-sm">
                  {history.data.map((row) => (
                    <li key={row.id} className="flex flex-wrap justify-between gap-2 px-3 py-2">
                      <span>
                        {new Date(row.changedAt).toLocaleDateString(locale === 'ar' ? 'ar-TN' : `${locale}-TN`, { dateStyle: 'medium', timeZone: 'Africa/Tunis' })}
                        {row.variantName ? ` · ${row.variantName}` : ''}
                        {row.changedBy ? ` · ${row.changedBy}` : ''}
                      </span>
                      <span className="ltr-nums font-semibold">
                        {formatTND(row.oldMillimes, locale)} → {formatTND(row.newMillimes, locale)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">{t('menuUi.noPriceHistory')}</p>
              )}
            </div>
          ) : null}

          <FormError>{formError}</FormError>
          {canEdit ? (
            <SheetFooter className="flex-row flex-wrap justify-between gap-2">
              {item ? (
                <Button type="button" variant="ghost" className="text-destructive" onClick={() => setConfirmDelete(true)}>
                  <Trash2 aria-hidden="true" />
                  {tc('delete')}
                </Button>
              ) : (
                <span />
              )}
              <Button type="submit" loading={saving}>
                {tc('save')}
              </Button>
            </SheetFooter>
          ) : null}
        </form>
        <ConfirmDialog
          open={confirmDelete}
          onOpenChange={setConfirmDelete}
          title={t('menuUi.deleteItemTitle', { name: item?.name.fr ?? '' })}
          description={t('menuUi.deleteItemBody')}
          confirmLabel={tc('delete')}
          loading={deleting}
          onConfirm={() => void remove()}
        />
      </SheetContent>
    </Sheet>
  );
}
