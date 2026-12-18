'use client';

import { useQuery } from '@tanstack/react-query';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  ErrorState,
  FormError,
  FormField,
  Input,
  Skeleton,
  toast,
} from '@ordery/ui';
import { Copy, Download, FileDown, Pencil, Plus, QrCode, RefreshCw, Rows3, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { ConfirmDialog } from '@/components/dashboard/confirm-dialog';
import { dashKeys, useDashMutation, useErrorMessage } from '@/components/dashboard/hooks';
import type { TableDto } from '@/components/dashboard/types';
import { api } from '@/lib/api-client';

export interface TablesScreenProps {
  venueId: string;
  venueName: string;
  venueQrUrl: string;
  venueQrToken: string;
  canWrite: boolean;
}

async function copy(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(done);
  } catch {
    /* clipboard blocked: the link is still visible to copy by hand */
  }
}

export function TablesScreen({ venueId, venueName, venueQrUrl, venueQrToken, canWrite }: TablesScreenProps) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const locale = useLocale();
  const errorMessage = useErrorMessage();
  const key = dashKeys.tables(venueId);
  const tables = useQuery({
    queryKey: key,
    queryFn: () => api.get<{ items: TableDto[] }>(`/biz/venues/${venueId}/tables`).then((r) => r.items),
  });
  const [label, setLabel] = useState('');
  const [zone, setZone] = useState('');
  const [bulkOpen, setBulkOpen] = useState(false);
  const [editing, setEditing] = useState<TableDto | null>(null);
  const [confirm, setConfirm] = useState<{ kind: 'delete' | 'regenerate'; table: TableDto } | null>(null);

  const create = useDashMutation({
    mutationFn: () => api.post<TableDto>(`/biz/venues/${venueId}/tables`, { label: label.trim(), zone: zone.trim() || null }),
    success: (table) => t('tablesUi.created', { label: table.label }),
    onSuccess: () => setLabel(''),
    invalidate: [key, dashKeys.overview(venueId)],
  });
  const action = useDashMutation({
    mutationFn: (c: { kind: 'delete' | 'regenerate'; table: TableDto }) =>
      c.kind === 'delete' ? api.delete(`/biz/tables/${c.table.id}`) : api.post(`/biz/tables/${c.table.id}/regenerate-token`),
    success: (_d, c) => (c.kind === 'regenerate' ? t('tablesUi.regenerated', { label: c.table.label }) : null),
    onSuccess: () => setConfirm(null),
    invalidate: [key],
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (label.trim()) create.mutate(undefined);
  }

  const zones = [...new Set((tables.data ?? []).map((tbl) => tbl.zone ?? ''))];
  const pdfUrl = `/api/v1/biz/venues/${venueId}/tables/qr.pdf?locale=${locale}`;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('tables.venueQr')}</CardTitle>
            <CardDescription>{t('tablesUi.venueQrHint')}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-4">
            {/* eslint-disable-next-line @next/next/no-img-element -- server-rendered SVG QR code */}
            <img src={`/api/v1/biz/venues/${venueId}/qr.svg?v=${venueQrToken}`} alt={t('tablesUi.qrOf', { label: venueName })} className="size-36 rounded-lg border bg-white p-1" />
            <div className="min-w-0 flex-1 space-y-2">
              <p className="break-all text-xs text-muted-foreground" dir="ltr">
                {venueQrUrl}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button asChild size="sm" variant="outline">
                  <a href={`/api/v1/biz/venues/${venueId}/qr.svg?download=1`} download>
                    <Download aria-hidden="true" />
                    {t('tables.downloadSvg')}
                  </a>
                </Button>
                <Button size="sm" variant="ghost" onClick={() => void copy(venueQrUrl, t('ui.linkCopied'))}>
                  <Copy aria-hidden="true" />
                  {t('ui.copyLink')}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
        {canWrite ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('tables.add')}</CardTitle>
              <CardDescription>{t('tablesUi.addHint')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <form onSubmit={submit} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                <FormField label={t('tables.label')} required>
                  <Input value={label} maxLength={20} placeholder="T12" onChange={(e) => setLabel(e.target.value)} />
                </FormField>
                <FormField label={t('tables.zone')} hint={t('tables.zoneHint')}>
                  <Input list="table-zones" value={zone} maxLength={60} onChange={(e) => setZone(e.target.value)} />
                </FormField>
                <Button type="submit" loading={create.isPending} disabled={!label.trim()}>
                  <Plus aria-hidden="true" />
                  {tc('add')}
                </Button>
              </form>
              <datalist id="table-zones">
                {zones.filter(Boolean).map((z) => (
                  <option key={z} value={z} />
                ))}
              </datalist>
              <div className="flex flex-wrap gap-2 border-t pt-3">
                <Button variant="outline" onClick={() => setBulkOpen(true)}>
                  <Rows3 aria-hidden="true" />
                  {t('tables.addBulk')}
                </Button>
                {tables.data && tables.data.length > 0 ? (
                  <Button asChild variant="soft">
                    <a href={pdfUrl} download>
                      <FileDown aria-hidden="true" />
                      {t('tables.downloadPdf')}
                    </a>
                  </Button>
                ) : null}
              </div>
            </CardContent>
          </Card>
        ) : tables.data && tables.data.length > 0 ? (
          <Card>
            <CardContent className="p-5">
              <Button asChild variant="soft">
                <a href={pdfUrl} download>
                  <FileDown aria-hidden="true" />
                  {t('tables.downloadPdf')}
                </a>
              </Button>
            </CardContent>
          </Card>
        ) : null}
      </div>

      {tables.isLoading ? <Skeleton className="h-64 w-full" /> : null}
      {tables.isError ? (
        <ErrorState title={t('ui.loadError')} description={errorMessage(tables.error)} action={<Button onClick={() => void tables.refetch()}>{tc('retry')}</Button>} />
      ) : null}
      {tables.data && tables.data.length === 0 ? <EmptyState icon={<QrCode aria-hidden="true" />} title={t('tables.empty')} description={t('tablesUi.emptyHint')} /> : null}

      {tables.data && tables.data.length > 0
        ? zones.map((z) => {
            const list = (tables.data ?? []).filter((tbl) => (tbl.zone ?? '') === z);
            return (
              <section key={z || 'none'} className="space-y-3" aria-label={z || t('tablesUi.noZone')}>
                <h2 className="text-lg font-bold">
                  {z || t('tablesUi.noZone')} <span className="text-sm font-normal text-muted-foreground">({list.length})</span>
                </h2>
                <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                  {list.map((table) => (
                    <li key={table.id}>
                      <Card className="h-full">
                        <CardContent className="space-y-2 p-3 text-center">
                          {/* eslint-disable-next-line @next/next/no-img-element -- server-rendered SVG QR code */}
                          <img
                            src={`/api/v1/biz/tables/${table.id}/qr.svg?v=${table.qrToken}`}
                            alt={t('tablesUi.qrOf', { label: table.label })}
                            loading="lazy"
                            className="mx-auto aspect-square w-full max-w-36 rounded-lg border bg-white p-1"
                          />
                          <p className="text-lg font-bold">{table.label}</p>
                          <div className="flex flex-wrap justify-center gap-1">
                            <Button asChild size="icon-sm" variant="ghost" aria-label={`${t('tables.downloadSvg')} ${table.label}`}>
                              <a href={`/api/v1/biz/tables/${table.id}/qr.svg?download=1`} download>
                                <Download aria-hidden="true" />
                              </a>
                            </Button>
                            <Button size="icon-sm" variant="ghost" aria-label={`${t('ui.copyLink')} ${table.label}`} onClick={() => void copy(table.qrUrl, t('ui.linkCopied'))}>
                              <Copy aria-hidden="true" />
                            </Button>
                            {canWrite ? (
                              <>
                                <Button size="icon-sm" variant="ghost" aria-label={`${tc('edit')} ${table.label}`} onClick={() => setEditing(table)}>
                                  <Pencil aria-hidden="true" />
                                </Button>
                                <Button size="icon-sm" variant="ghost" aria-label={`${t('tables.regenerate')} ${table.label}`} onClick={() => setConfirm({ kind: 'regenerate', table })}>
                                  <RefreshCw aria-hidden="true" />
                                </Button>
                                <Button size="icon-sm" variant="ghost" aria-label={`${tc('delete')} ${table.label}`} onClick={() => setConfirm({ kind: 'delete', table })}>
                                  <Trash2 aria-hidden="true" />
                                </Button>
                              </>
                            ) : null}
                          </div>
                        </CardContent>
                      </Card>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })
        : null}

      {bulkOpen ? <BulkTablesDialog venueId={venueId} zones={zones.filter(Boolean)} onClose={() => setBulkOpen(false)} /> : null}
      {editing ? <EditTableDialog venueId={venueId} table={editing} onClose={() => setEditing(null)} /> : null}
      <ConfirmDialog
        open={Boolean(confirm)}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={
          confirm?.kind === 'regenerate'
            ? t('tables.regenerate') + ` — ${confirm.table.label}`
            : t('tablesUi.deleteTitle', { label: confirm?.table.label ?? '' })
        }
        description={confirm?.kind === 'regenerate' ? t('tables.regenerateWarning') : t('tablesUi.deleteBody')}
        confirmLabel={confirm?.kind === 'regenerate' ? t('tables.regenerate') : tc('delete')}
        loading={action.isPending}
        onConfirm={() => confirm && action.mutate(confirm)}
      />
    </div>
  );
}

function BulkTablesDialog({ venueId, zones, onClose }: { venueId: string; zones: string[]; onClose: () => void }) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const [prefix, setPrefix] = useState('T');
  const [from, setFrom] = useState('1');
  const [to, setTo] = useState('20');
  const [zone, setZone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const a = Number.parseInt(from, 10);
  const b = Number.parseInt(to, 10);
  const valid = Number.isInteger(a) && Number.isInteger(b) && a >= 0 && b >= a && b - a < 200;
  const create = useDashMutation({
    mutationFn: () =>
      api.post<{ created: TableDto[]; skipped: string[] }>(`/biz/venues/${venueId}/tables/bulk`, {
        prefix: prefix.trim(),
        from: a,
        to: b,
        zone: zone.trim() || null,
      }),
    success: (r) => t('tablesUi.bulkCreated', { count: r.created.length, skipped: r.skipped.length }),
    onSuccess: () => onClose(),
    onError: () => setError(null),
    invalidate: [dashKeys.tables(venueId), dashKeys.overview(venueId)],
  });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) create.mutate(undefined);
            else setError(t('tablesUi.bulkInvalid'));
          }}
          className="space-y-4"
        >
          <DialogHeader>
            <DialogTitle>{t('tables.addBulk')}</DialogTitle>
            <DialogDescription>{t('tablesUi.bulkHint')}</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-3 gap-3">
            <FormField label={t('tables.prefix')}>
              <Input value={prefix} maxLength={10} onChange={(e) => setPrefix(e.target.value)} />
            </FormField>
            <FormField label={t('tables.from')}>
              <Input type="number" min={0} max={999} className="ltr-nums" value={from} onChange={(e) => setFrom(e.target.value)} />
            </FormField>
            <FormField label={t('tables.to')}>
              <Input type="number" min={0} max={999} className="ltr-nums" value={to} onChange={(e) => setTo(e.target.value)} />
            </FormField>
          </div>
          <FormField label={t('tables.zone')} hint={t('tables.zoneHint')}>
            <Input list="bulk-zones" value={zone} maxLength={60} onChange={(e) => setZone(e.target.value)} />
          </FormField>
          <datalist id="bulk-zones">
            {zones.map((z) => (
              <option key={z} value={z} />
            ))}
          </datalist>
          {valid ? (
            <p className="text-sm text-muted-foreground">
              {t('tablesUi.bulkPreview', { first: `${prefix.trim()}${a}`, last: `${prefix.trim()}${b}`, count: b - a + 1 })}
            </p>
          ) : null}
          <FormError>{error}</FormError>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {tc('cancel')}
            </Button>
            <Button type="submit" loading={create.isPending} disabled={!valid}>
              {tc('create')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EditTableDialog({ venueId, table, onClose }: { venueId: string; table: TableDto; onClose: () => void }) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const [label, setLabel] = useState(table.label);
  const [zone, setZone] = useState(table.zone ?? '');
  const save = useDashMutation({
    mutationFn: () => api.patch(`/biz/tables/${table.id}`, { label: label.trim(), zone: zone.trim() || null }),
    success: tc('saved'),
    onSuccess: () => onClose(),
    invalidate: [dashKeys.tables(venueId)],
  });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (label.trim()) save.mutate(undefined);
          }}
          className="space-y-4"
        >
          <DialogHeader>
            <DialogTitle>{tc('edit')} — {table.label}</DialogTitle>
            <DialogDescription>{t('tablesUi.editHint')}</DialogDescription>
          </DialogHeader>
          <FormField label={t('tables.label')} required>
            <Input value={label} maxLength={20} onChange={(e) => setLabel(e.target.value)} />
          </FormField>
          <FormField label={t('tables.zone')}>
            <Input value={zone} maxLength={60} onChange={(e) => setZone(e.target.value)} />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {tc('cancel')}
            </Button>
            <Button type="submit" loading={save.isPending}>
              {tc('save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
