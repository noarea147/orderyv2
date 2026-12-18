'use client';

import { formatTND, type Locale } from '@ordery/shared';
import {
  Badge,
  Button,
  Card,
  CardContent,
  FormError,
  Input,
  MoneyInput,
  NativeSelect,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
} from '@ordery/ui';
import { Camera, Download, FileSpreadsheet, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { api } from '@/lib/api-client';
import { useErrorMessage } from './hooks';
import type { CsvPreviewDto, ImportedMenuDto } from './types';

export interface ImportResultDto {
  menuId: string;
  sectionsCreated: number;
  itemsCreated: number;
  itemsUpdated: number;
  priceChanges: number;
  physicalMenusAffected: number;
}

export interface MenuImportProps {
  venueId: string;
  mode: 'csv' | 'photo';
  /** Target menu (default: the venue's default menu). */
  menuId?: string;
  /** Offer "replace the menu" in addition to "add to the menu". */
  allowReplace?: boolean;
  onDone: (result: ImportResultDto) => void;
}

/**
 * Menu import (spec §6.1 step 5): CSV with a downloadable template, or a photo read by the AI.
 * Both end in an editable review of sections / items / prices before anything is saved.
 */
export function MenuImport({ venueId, mode, menuId, allowReplace = false, onDone }: MenuImportProps) {
  const t = useTranslations('dashboard');
  const tg = useTranslations();
  const tc = useTranslations('common');
  const locale = useLocale() as Locale;
  const errorMessage = useErrorMessage();
  const inputId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<CsvPreviewDto | null>(null);
  const [menu, setMenu] = useState<ImportedMenuDto | null>(null);
  const [commitMode, setCommitMode] = useState<'append' | 'replace'>('append');
  const [saving, setSaving] = useState(false);

  async function readFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    setPreview(null);
    setMenu(null);
    try {
      const form = new FormData();
      form.set('file', file);
      if (mode === 'csv') {
        const result = await api.post<CsvPreviewDto>(`/biz/venues/${venueId}/import/csv`, form);
        setPreview(result);
        setMenu(result.menu);
      } else {
        const result = await api.post<{ menu: ImportedMenuDto }>(`/biz/venues/${venueId}/import/photo`, form);
        setMenu(result.menu);
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function commit() {
    if (!menu) return;
    setSaving(true);
    try {
      const result = await api.post<ImportResultDto>(`/biz/venues/${venueId}/import/commit`, {
        menuId,
        menu,
        mode: commitMode,
      });
      toast.success(t('menuUi.importDone', { items: result.itemsCreated, updated: result.itemsUpdated }));
      setMenu(null);
      setPreview(null);
      onDone(result);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  function updateItem(si: number, ii: number, patch: Partial<ImportedMenuDto['sections'][number]['items'][number]>) {
    if (!menu) return;
    setMenu({
      sections: menu.sections.map((s, i) =>
        i !== si ? s : { ...s, items: s.items.map((item, j) => (j === ii ? { ...item, ...patch } : item)) },
      ),
    });
  }

  function removeItem(si: number, ii: number) {
    if (!menu) return;
    setMenu({
      sections: menu.sections
        .map((s, i) => (i !== si ? s : { ...s, items: s.items.filter((_, j) => j !== ii) }))
        .filter((s) => s.items.length > 0),
    });
  }

  const itemCount = menu?.sections.reduce((n, s) => n + s.items.length, 0) ?? 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {mode === 'csv' ? (
          <Button asChild variant="outline">
            <a href={`/api/v1/biz/venues/${venueId}/import/csv-template`} download="ordery-menu.csv">
              <Download aria-hidden="true" />
              {t('onboarding.downloadTemplate')}
            </a>
          </Button>
        ) : null}
        <Button asChild variant="soft">
          <label htmlFor={inputId} className="cursor-pointer">
            {mode === 'csv' ? <FileSpreadsheet aria-hidden="true" /> : <Camera aria-hidden="true" />}
            {mode === 'csv' ? t('menuUi.chooseCsv') : t('menuUi.choosePhoto')}
          </label>
        </Button>
        <input
          id={inputId}
          type="file"
          className="sr-only"
          accept={mode === 'csv' ? '.csv,text/csv' : 'image/jpeg,image/png,image/webp,image/heic,.heic'}
          onChange={(e) => {
            void readFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </div>
      <p className="text-sm text-muted-foreground">{mode === 'csv' ? t('menuUi.csvHelp') : t('menuUi.photoHelp')}</p>

      {busy ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <Spinner />
          {mode === 'csv' ? t('menuUi.readingCsv') : t('menuUi.readingPhoto')}
        </div>
      ) : null}
      <FormError>{error}</FormError>

      {preview && preview.errors.length > 0 ? (
        <Card className="border-warning">
          <CardContent className="space-y-2 p-4">
            <p className="font-semibold">{t('menuEditor.importCsvErrors', { count: preview.errors.length })}</p>
            <ul className="max-h-48 space-y-1 overflow-auto text-sm">
              {preview.errors.slice(0, 100).map((e, i) => (
                <li key={i}>
                  <span className="ltr-nums font-semibold">{t('menuUi.csvRow', { row: e.row })}</span> · {e.field} —{' '}
                  {tg(`bizApi.csvErrors.${e.code}`)}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      {menu ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold">{t('menuEditor.importReview')}</p>
            <Badge variant="secondary">{t('menuUi.importStats', { sections: menu.sections.length, items: itemCount })}</Badge>
          </div>
          <div className="max-h-[28rem] space-y-4 overflow-auto rounded-xl border p-3">
            {menu.sections.map((section, si) => (
              <div key={si} className="space-y-2">
                <Input
                  aria-label={t('menuEditor.sectionName')}
                  className="font-bold"
                  value={section.name.fr}
                  onChange={(e) =>
                    setMenu({
                      sections: menu.sections.map((s, i) =>
                        i === si ? { ...s, name: { ...s.name, fr: e.target.value } } : s,
                      ),
                    })
                  }
                />
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('menuEditor.itemName')}</TableHead>
                      <TableHead className="w-40">{tc('price')}</TableHead>
                      <TableHead className="w-12">
                        <span className="sr-only">{tc('actions')}</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {section.items.map((item, ii) => (
                      <TableRow key={ii}>
                        <TableCell>
                          <Input
                            aria-label={t('menuEditor.itemName')}
                            value={item.name.fr}
                            onChange={(e) => updateItem(si, ii, { name: { ...item.name, fr: e.target.value } })}
                          />
                          {item.variants && item.variants.length > 0 ? (
                            <p className="mt-1 text-xs text-muted-foreground">
                              {item.variants.map((v) => `${v.name} ${formatTND(v.priceMillimes, locale)}`).join(' · ')}
                            </p>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          <MoneyInput
                            aria-label={tc('price')}
                            value={item.priceMillimes}
                            onValueChange={(v) => updateItem(si, ii, { priceMillimes: v ?? 0 })}
                          />
                        </TableCell>
                        <TableCell>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={tc('delete')}
                            onClick={() => removeItem(si, ii)}
                          >
                            <Trash2 aria-hidden="true" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {allowReplace ? (
              <NativeSelect
                aria-label={t('menuUi.importMode')}
                className="w-auto"
                value={commitMode}
                onChange={(e) => setCommitMode(e.target.value as 'append' | 'replace')}
              >
                <option value="append">{t('menuUi.importAppend')}</option>
                <option value="replace">{t('menuUi.importReplace')}</option>
              </NativeSelect>
            ) : null}
            <Button onClick={() => void commit()} loading={saving} disabled={itemCount === 0}>
              {t('menuUi.importSave', { count: itemCount })}
            </Button>
            <Button variant="ghost" onClick={() => setMenu(null)}>
              {tc('cancel')}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
