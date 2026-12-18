'use client';

import { useQuery } from '@tanstack/react-query';
import { formatTND, type Locale } from '@ordery/shared';
import { Button, FormField, Input, MoneyInput, NativeSelect, Skeleton } from '@ordery/ui';
import { Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { api } from '@/lib/api-client';
import { dashKeys, useDashMutation } from './hooks';
import type { ItemDto, MenuTreeDto, SectionDto } from './types';

const NEW_SECTION = '__new__';

/**
 * The "type my menu" path of the onboarding wizard: add sections and priced items quickly, with
 * a live list of what is already there. The full editor (variants, photos…) is one click away.
 */
export function QuickMenuBuilder({ venueId, onChanged }: { venueId: string; onChanged?: () => void }) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const locale = useLocale() as Locale;
  const tree = useQuery({
    queryKey: dashKeys.menus(venueId),
    queryFn: () => api.get<MenuTreeDto>(`/biz/venues/${venueId}/menus`),
  });
  const menu = tree.data?.menus.find((m) => m.isDefault) ?? tree.data?.menus[0];
  const sections = menu?.sections ?? [];
  const [sectionId, setSectionId] = useState<string>('');
  const [sectionName, setSectionName] = useState('');
  const [name, setName] = useState('');
  const [price, setPrice] = useState<number | null>(null);
  const selected = sectionId || sections[sections.length - 1]?.id || NEW_SECTION;

  const add = useDashMutation({
    mutationFn: async () => {
      if (!menu) throw new Error('no menu');
      let target = selected;
      if (target === NEW_SECTION) {
        const section = await api.post<SectionDto>(`/biz/menus/${menu.id}/sections`, {
          name: { fr: sectionName.trim() },
        });
        target = section.id;
      }
      const item = await api.post<ItemDto>('/biz/items', { sectionId: target, name: { fr: name.trim() }, priceMillimes: price ?? 0 });
      return { item, sectionId: target };
    },
    invalidate: [dashKeys.menus(venueId), dashKeys.checklist(venueId)],
    onSuccess: (result) => {
      setSectionId(result.sectionId);
      setSectionName('');
      setName('');
      setPrice(null);
      onChanged?.();
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || price === null || (selected === NEW_SECTION && !sectionName.trim())) return;
    add.mutate(undefined);
  }

  if (tree.isLoading) return <Skeleton className="h-48 w-full" />;

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <form onSubmit={submit} className="space-y-3 rounded-xl border p-4">
        <FormField label={t('menuUi.section')}>
          <NativeSelect value={selected} onChange={(e) => setSectionId(e.target.value)}>
            {sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name.fr}
              </option>
            ))}
            <option value={NEW_SECTION}>{t('menuUi.newSection')}</option>
          </NativeSelect>
        </FormField>
        {selected === NEW_SECTION ? (
          <FormField label={t('menuEditor.sectionName')} required hint={t('menuUi.sectionExamples')}>
            <Input value={sectionName} maxLength={120} onChange={(e) => setSectionName(e.target.value)} />
          </FormField>
        ) : null}
        <FormField label={t('menuEditor.itemName')} required hint={t('menuUi.itemExamples')}>
          <Input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
        </FormField>
        <FormField label={tc('price')} required>
          <MoneyInput value={price} onValueChange={setPrice} placeholder={t('menuEditor.pricePlaceholder')} />
        </FormField>
        <Button type="submit" loading={add.isPending}>
          <Plus aria-hidden="true" />
          {t('menuEditor.addItem')}
        </Button>
      </form>
      <div className="space-y-3">
        {sections.length === 0 ? (
          <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
            {t('menuEditor.emptyBody')}
          </p>
        ) : (
          sections.map((s) => (
            <div key={s.id} className="rounded-xl border p-3">
              <p className="font-bold">{s.name.fr}</p>
              {s.items.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('menuUi.sectionEmpty')}</p>
              ) : (
                <ul className="mt-1 divide-y text-sm">
                  {s.items.map((item) => (
                    <li key={item.id} className="flex justify-between gap-2 py-1.5">
                      <span>{item.name.fr}</span>
                      <span className="ltr-nums font-semibold">{formatTND(item.priceMillimes, locale)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
