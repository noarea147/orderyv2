'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Input, Textarea, cn, toast } from '@tawla/ui';
import { Languages } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { dashKeys, useErrorMessage } from '@/components/dashboard/hooks';
import type { ItemDto, MenuDto, SectionDto } from '@/components/dashboard/types';
import { api } from '@/lib/api-client';

type Lang = 'fr' | 'ar' | 'en';
const LANGS: Lang[] = ['fr', 'ar', 'en'];

function Field({
  lang,
  value,
  multiline,
  label,
  onSave,
  disabled,
}: {
  lang: Lang;
  value: string;
  multiline?: boolean;
  label: string;
  onSave: (value: string) => Promise<void>;
  disabled?: boolean;
}) {
  const [text, setText] = useState(value);
  const [saving, setSaving] = useState(false);
  const missing = lang !== 'fr' && !text.trim();
  const common = {
    'aria-label': label,
    dir: lang === 'ar' ? 'rtl' : 'ltr',
    lang,
    value: text,
    disabled: disabled || saving,
    className: cn(missing && 'border-warning bg-warning/5'),
    onChange: (e: { target: { value: string } }) => setText(e.target.value),
    onBlur: async () => {
      if (text.trim() === value.trim()) return;
      if (lang === 'fr' && !text.trim()) {
        setText(value);
        return;
      }
      setSaving(true);
      try {
        await onSave(text.trim());
      } catch {
        setText(value);
      } finally {
        setSaving(false);
      }
    },
  } as const;
  return multiline ? <Textarea rows={2} maxLength={600} {...common} /> : <Input maxLength={120} {...common} />;
}

/**
 * Translation grid (spec §6.2): FR / AR / EN side by side for section names, item names and
 * descriptions, saved on blur; missing translations highlighted; optional AI auto-translate.
 */
export function TranslationsTab({
  venueId,
  menu,
  aiEnabled,
  canEdit,
}: {
  venueId: string;
  menu: MenuDto;
  aiEnabled: boolean;
  canEdit: boolean;
}) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const queryClient = useQueryClient();
  const errorMessage = useErrorMessage();
  const [translating, setTranslating] = useState(false);
  const refresh = () => queryClient.invalidateQueries({ queryKey: dashKeys.menus(venueId) });

  const missing = menu.sections.reduce(
    (n, s) =>
      n +
      (!s.name.ar || !s.name.en ? 1 : 0) +
      s.items.filter((i) => !i.name.ar || !i.name.en || (i.description?.fr && (!i.description.ar || !i.description.en))).length,
    0,
  );

  async function saveSection(section: SectionDto, lang: Lang, value: string) {
    try {
      await api.patch(`/biz/sections/${section.id}`, { name: { ...section.name, [lang]: value || null } });
      await refresh();
    } catch (error) {
      toast.error(errorMessage(error));
      throw error;
    }
  }

  async function saveItem(item: ItemDto, field: 'name' | 'description', lang: Lang, value: string) {
    try {
      if (field === 'name') {
        await api.patch(`/biz/items/${item.id}`, { name: { ...item.name, [lang]: value || null } });
      } else {
        const description = { fr: item.description?.fr ?? null, ar: item.description?.ar ?? null, en: item.description?.en ?? null, [lang]: value || null };
        await api.patch(`/biz/items/${item.id}`, {
          description: description.fr || description.ar || description.en ? description : null,
        });
      }
      await refresh();
    } catch (error) {
      toast.error(errorMessage(error));
      throw error;
    }
  }

  async function autoTranslate() {
    setTranslating(true);
    try {
      const result = await api.post<{ translated: number; remaining: number }>(`/biz/venues/${venueId}/ai/translate-menu`, {
        menuId: menu.id,
        overwrite: false,
      });
      toast.success(t('menuUi.translatedCount', { count: result.translated }));
      await refresh();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setTranslating(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {missing > 0 ? t('menuUi.missingTranslations', { count: missing }) : t('menuUi.allTranslated')}
        </p>
        {aiEnabled && canEdit ? (
          <Button variant="soft" loading={translating} disabled={missing === 0} onClick={() => void autoTranslate()}>
            <Languages aria-hidden="true" />
            {translating ? t('menuEditor.translating') : t('menuEditor.autoTranslate')}
          </Button>
        ) : null}
      </div>
      <div className="overflow-x-auto rounded-xl border">
        <div className="min-w-[48rem]">
          <div className="grid grid-cols-3 gap-2 border-b bg-muted/50 p-2 text-sm font-semibold">
            {LANGS.map((lang) => (
              <span key={lang}>{tc(`languages.${lang}`)}</span>
            ))}
          </div>
          {menu.sections.map((section) => (
            <div key={section.id} className="border-b last:border-b-0">
              <div className="grid grid-cols-3 gap-2 bg-secondary/5 p-2">
                {LANGS.map((lang) => (
                  <Field
                    key={`${section.id}-${lang}-${section.name[lang] ?? ''}`}
                    lang={lang}
                    label={`${t('menuEditor.sectionName')} (${tc(`languages.${lang}`)})`}
                    value={section.name[lang] ?? ''}
                    disabled={!canEdit}
                    onSave={(v) => saveSection(section, lang, v)}
                  />
                ))}
              </div>
              {section.items.map((item) => (
                <div key={item.id} className="space-y-1 p-2">
                  <div className="grid grid-cols-3 gap-2">
                    {LANGS.map((lang) => (
                      <Field
                        key={`${item.id}-n-${lang}-${item.name[lang] ?? ''}`}
                        lang={lang}
                        label={`${t('menuEditor.itemName')} (${tc(`languages.${lang}`)})`}
                        value={item.name[lang] ?? ''}
                        disabled={!canEdit}
                        onSave={(v) => saveItem(item, 'name', lang, v)}
                      />
                    ))}
                  </div>
                  {item.description?.fr || item.description?.ar || item.description?.en ? (
                    <div className="grid grid-cols-3 gap-2">
                      {LANGS.map((lang) => (
                        <Field
                          key={`${item.id}-d-${lang}-${item.description?.[lang] ?? ''}`}
                          lang={lang}
                          multiline
                          label={`${t('menuEditor.itemDescription')} (${tc(`languages.${lang}`)})`}
                          value={item.description?.[lang] ?? ''}
                          disabled={!canEdit}
                          onSave={(v) => saveItem(item, 'description', lang, v)}
                        />
                      ))}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <Badge variant="warning">{t('ui.translationMissing')}</Badge>
        {t('menuUi.translationsHint')}
      </p>
    </div>
  );
}
