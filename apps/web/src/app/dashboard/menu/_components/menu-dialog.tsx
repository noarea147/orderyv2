'use client';

import {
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
} from '@ordery/ui';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { useErrorMessage } from '@/components/dashboard/hooks';
import type { MenuDto } from '@/components/dashboard/types';
import { api } from '@/lib/api-client';

/** Create or edit a menu: name, optional daily time window (e.g. Breakfast 07:00–11:00), default flag. */
export function MenuDialog({
  venueId,
  menu,
  onOpenChange,
  onSaved,
}: {
  venueId: string;
  /** `null` creates a menu. */
  menu: MenuDto | null;
  onOpenChange: (open: boolean) => void;
  onSaved: (menuId: string) => void;
}) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const te = useTranslations('errors');
  const errorMessage = useErrorMessage();
  const [name, setName] = useState(menu?.name ?? '');
  const [windowed, setWindowed] = useState(Boolean(menu?.activeFrom));
  const [from, setFrom] = useState(menu?.activeFrom ?? '07:00');
  const [to, setTo] = useState(menu?.activeTo ?? '11:00');
  const [isDefault, setIsDefault] = useState(menu?.isDefault ?? false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError(te('required'));
      return;
    }
    setSaving(true);
    setError(null);
    const body = {
      name: name.trim(),
      activeFrom: windowed ? from : null,
      activeTo: windowed ? to : null,
      ...(menu?.isDefault ? {} : { isDefault }),
    };
    try {
      const saved = menu
        ? await api.patch<{ id: string }>(`/biz/menus/${menu.id}`, body)
        : await api.post<{ id: string }>(`/biz/venues/${venueId}/menus`, body);
      onSaved(saved.id);
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <form onSubmit={submit} className="space-y-4" noValidate>
          <DialogHeader>
            <DialogTitle>{menu ? t('menuUi.editMenu') : t('menuEditor.addMenu')}</DialogTitle>
            <DialogDescription>{t('menuUi.menuDialogHint')}</DialogDescription>
          </DialogHeader>
          <FormField label={t('menuEditor.menuName')} required hint={t('menuUi.menuNameExamples')}>
            <Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
          </FormField>
          <label className="flex min-h-10 items-center gap-2 text-sm font-semibold">
            <Checkbox checked={!windowed} onCheckedChange={(v) => setWindowed(v !== true)} />
            {t('menuEditor.allDay')}
          </label>
          {windowed ? (
            <div className="grid grid-cols-2 gap-3">
              <FormField label={t('menuUi.windowFrom')}>
                <Input type="time" className="ltr-nums" value={from} onChange={(e) => setFrom(e.target.value)} />
              </FormField>
              <FormField label={t('menuUi.windowTo')}>
                <Input type="time" className="ltr-nums" value={to} onChange={(e) => setTo(e.target.value)} />
              </FormField>
            </div>
          ) : null}
          {!menu?.isDefault ? (
            <label className="flex min-h-10 items-center gap-2 text-sm">
              <Checkbox checked={isDefault} onCheckedChange={(v) => setIsDefault(v === true)} />
              {t('menuEditor.defaultMenu')}
            </label>
          ) : null}
          <FormError>{error}</FormError>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {tc('cancel')}
            </Button>
            <Button type="submit" loading={saving}>
              {tc('save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
