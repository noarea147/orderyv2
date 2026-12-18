'use client';

import {
  PHYSICAL_MENU_FORMATS,
  PHYSICAL_MENU_MATERIALS,
  PHYSICAL_MENU_SIZES,
  templateLayoutSchema,
  type Locale,
} from '@ordery/shared';
import {
  Badge,
  Button,
  Card,
  CardContent,
  Checkbox,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  ErrorState,
  FormField,
  Input,
  MoneyInput,
  NativeSelect,
  Skeleton,
  Switch,
  Textarea,
  toast,
} from '@ordery/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LayoutTemplate, Pencil, Plus, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { useErrorMessage } from '@/components/dashboard/hooks';
import { api } from '@/lib/api-client';
import type { TemplateDto } from '@/server/physical-menu/templates';
import { money } from '@/app/dashboard/physical-menu/_components/format';

type Row = TemplateDto & { orderCount: number };

interface Draft {
  id: string | null;
  code: string;
  name: string;
  format: string;
  sizes: string[];
  materials: string[];
  basePriceMillimes: number | null;
  previewImage: string;
  layoutJson: string;
  active: boolean;
}

const EMPTY_LAYOUT = {
  columns: 2,
  capacity: 30,
  orientation: 'portrait',
  tileMm: { width: 10, height: 14 },
  showDescriptions: true,
  qr: 'venue',
};

const toDraft = (row: Row | null): Draft =>
  row
    ? {
        id: row.id,
        code: row.code,
        name: row.name,
        format: row.format,
        sizes: row.sizes,
        materials: row.materials,
        basePriceMillimes: row.basePriceMillimes,
        previewImage: row.previewImage ?? '',
        layoutJson: JSON.stringify(row.layout, null, 2),
        active: row.active,
      }
    : {
        id: null,
        code: '',
        name: '',
        format: 'wall_board',
        sizes: ['A3'],
        materials: ['pvc_forex'],
        basePriceMillimes: 30000,
        previewImage: '',
        layoutJson: JSON.stringify(EMPTY_LAYOUT, null, 2),
        active: true,
      };

export function TemplatesManager() {
  const t = useTranslations('physicalMenu');
  const ta = useTranslations('physicalMenu.admin');
  const locale = useLocale() as Locale;
  const queryClient = useQueryClient();
  const errorMessage = useErrorMessage();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [layoutError, setLayoutError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const list = useQuery({
    queryKey: ['admin', 'templates'],
    queryFn: () => api.get<{ items: Row[] }>('/admin/templates'),
  });

  async function save() {
    if (!draft) return;
    let layout: unknown;
    try {
      layout = JSON.parse(draft.layoutJson);
    } catch {
      setLayoutError(ta('invalidJson'));
      return;
    }
    const parsed = templateLayoutSchema.safeParse(layout);
    if (!parsed.success) {
      setLayoutError(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join(' · '));
      return;
    }
    setLayoutError(null);
    const body = {
      ...(draft.id ? {} : { code: draft.code.trim() }),
      name: draft.name.trim(),
      format: draft.format,
      sizes: draft.sizes,
      materials: draft.materials,
      basePriceMillimes: draft.basePriceMillimes ?? 0,
      previewImage: draft.previewImage.trim() || null,
      layout: parsed.data,
      active: draft.active,
    };
    setSaving(true);
    try {
      if (draft.id) await api.patch(`/admin/templates/${draft.id}`, body);
      else await api.post('/admin/templates', body);
      toast.success(ta('saved'));
      setDraft(null);
      await queryClient.invalidateQueries({ queryKey: ['admin', 'templates'] });
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  async function remove(row: Row) {
    if (!window.confirm(ta('deleteConfirm'))) return;
    try {
      const res = await api.delete<{ deleted: boolean }>(`/admin/templates/${row.id}`);
      toast.success(res.deleted ? ta('deleted') : ta('deactivated'));
      await queryClient.invalidateQueries({ queryKey: ['admin', 'templates'] });
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }

  const toggle = (list: string[], value: string, on: boolean) =>
    on ? [...new Set([...list, value])] : list.filter((v) => v !== value);

  return (
    <div className="space-y-4">
      <Button onClick={() => setDraft(toDraft(null))}>
        <Plus aria-hidden />
        {ta('newTemplate')}
      </Button>
      {list.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : list.isError ? (
        <ErrorState title={errorMessage(list.error)} />
      ) : list.data.items.length === 0 ? (
        <EmptyState icon={<LayoutTemplate aria-hidden />} title={ta('noTemplates')} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {list.data.items.map((row) => (
            <Card key={row.id}>
              <CardContent className="flex gap-4 p-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={row.previewUrl} alt="" className="h-36 w-auto shrink-0 rounded-md bg-muted object-contain" loading="lazy" />
                <div className="min-w-0 flex-1 space-y-1 text-sm">
                  <p className="flex flex-wrap items-center gap-2 font-bold">
                    {row.name}
                    <Badge variant={row.active ? 'success' : 'neutral'}>{row.active ? ta('active') : ta('inactive')}</Badge>
                  </p>
                  <p className="font-mono text-xs text-muted-foreground">{row.code}</p>
                  <p>{t(`formats.${row.format}` as 'formats.wall_board')}</p>
                  <p className="ltr-nums">{row.sizes.join(' · ')}</p>
                  <p>{row.materials.map((m) => t(`materials.${m}` as 'materials.pvc_forex')).join(' · ')}</p>
                  <p className="ltr-nums font-semibold">{money(row.basePriceMillimes, locale)}</p>
                  <p className="text-muted-foreground">{ta('ordersCount', { count: row.orderCount })}</p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button size="sm" variant="outline" onClick={() => setDraft(toDraft(row))}>
                      <Pencil aria-hidden />
                      {ta('edit')}
                    </Button>
                    <Button size="sm" variant="ghost" className="text-destructive" onClick={() => void remove(row)}>
                      <Trash2 aria-hidden />
                      {ta('delete')}
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={!!draft} onOpenChange={(open) => !open && setDraft(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{draft?.id ? ta('editTemplate') : ta('newTemplate')}</DialogTitle>
          </DialogHeader>
          {draft ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label={ta('code')} hint="a-z, 0-9, _">
                <Input value={draft.code} disabled={!!draft.id} onChange={(e) => setDraft({ ...draft, code: e.target.value })} dir="ltr" />
              </FormField>
              <FormField label={ta('name')}>
                <Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
              </FormField>
              <FormField label={ta('format')}>
                <NativeSelect value={draft.format} onChange={(e) => setDraft({ ...draft, format: e.target.value })}>
                  {PHYSICAL_MENU_FORMATS.map((f) => (
                    <option key={f} value={f}>
                      {t(`formats.${f}`)}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
              <FormField label={ta('basePrice')}>
                <MoneyInput value={draft.basePriceMillimes} onValueChange={(v) => setDraft({ ...draft, basePriceMillimes: v })} />
              </FormField>
              <fieldset className="space-y-1">
                <legend className="text-sm font-semibold">{ta('sizes')}</legend>
                <div className="flex flex-wrap gap-3">
                  {PHYSICAL_MENU_SIZES.map((s) => (
                    <label key={s} className="flex items-center gap-1 text-sm">
                      <Checkbox
                        checked={draft.sizes.includes(s)}
                        onCheckedChange={(v) => setDraft({ ...draft, sizes: toggle(draft.sizes, s, v === true) })}
                      />
                      {s}
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset className="space-y-1">
                <legend className="text-sm font-semibold">{ta('materials')}</legend>
                <div className="flex flex-col gap-1">
                  {PHYSICAL_MENU_MATERIALS.map((m) => (
                    <label key={m} className="flex items-center gap-2 text-sm">
                      <Checkbox
                        checked={draft.materials.includes(m)}
                        onCheckedChange={(v) => setDraft({ ...draft, materials: toggle(draft.materials, m, v === true) })}
                      />
                      {t(`materials.${m}`)}
                    </label>
                  ))}
                </div>
              </fieldset>
              <FormField label={ta('previewImage')} className="sm:col-span-2">
                <Input value={draft.previewImage} onChange={(e) => setDraft({ ...draft, previewImage: e.target.value })} dir="ltr" />
              </FormField>
              <FormField label={ta('layout')} hint={ta('layoutHelp')} error={layoutError ?? undefined} className="sm:col-span-2">
                <Textarea
                  value={draft.layoutJson}
                  onChange={(e) => setDraft({ ...draft, layoutJson: e.target.value })}
                  rows={10}
                  className="font-mono text-xs"
                  dir="ltr"
                  spellCheck={false}
                />
              </FormField>
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={draft.active} onCheckedChange={(v) => setDraft({ ...draft, active: v })} />
                {ta('active')}
              </label>
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDraft(null)}>
              {ta('cancel')}
            </Button>
            <Button onClick={() => void save()} loading={saving} disabled={!draft || draft.sizes.length === 0 || draft.materials.length === 0}>
              {ta('save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
