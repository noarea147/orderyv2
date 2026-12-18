'use client';

import { GOVERNORATES, type Labels } from '@ordery/shared';
import {
  Badge,
  Button,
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
  NativeSelect,
  Skeleton,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
} from '@ordery/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { useGrowthFormat } from '@/components/growth/format';
import { api, isApiClientError } from '@/lib/api-client';
import type { Catalog, CatalogEntry, CatalogNeighborhood, CatalogRamadan, ContentKind } from '@/server/admin/content';
import { ConfirmDialog, useErrorToast } from '../_components/shared';

const KEY = ['admin', 'content'];

export function ContentEditor() {
  const t = useTranslations('admin');
  const tc = useTranslations('common');
  const catalog = useQuery({ queryKey: KEY, queryFn: () => api.get<Catalog>('/admin/content') });
  if (catalog.isPending) return <Skeleton className="h-96 w-full" />;
  if (catalog.isError) return <ErrorState title={t('loadError')} action={<Button onClick={() => void catalog.refetch()}>{tc('retry')}</Button>} />;
  const data = catalog.data;
  return (
    <Tabs defaultValue="neighborhoods">
      <TabsList className="flex-wrap">
        <TabsTrigger value="neighborhoods">{t('content.governorates')}</TabsTrigger>
        <TabsTrigger value="amenities">{t('content.amenities')}</TabsTrigger>
        <TabsTrigger value="types">{t('content.venueTypes')}</TabsTrigger>
        <TabsTrigger value="ramadan">{t('content.ramadan')}</TabsTrigger>
      </TabsList>
      <TabsContent value="neighborhoods" className="space-y-6 pt-4">
        <NeighborhoodsPanel neighborhoods={data.neighborhoods} governorates={data.governorates} />
        <EntriesPanel kind="governorate" entries={data.governorates} title={t('content.governorateLabels')} />
      </TabsContent>
      <TabsContent value="amenities" className="pt-4">
        <EntriesPanel kind="amenity" entries={data.amenities} title={t('content.amenities')} />
      </TabsContent>
      <TabsContent value="types" className="pt-4">
        <EntriesPanel kind="venue_type" entries={data.venueTypes} title={t('content.venueTypes')} />
      </TabsContent>
      <TabsContent value="ramadan" className="pt-4">
        <RamadanPanel periods={data.ramadan} />
      </TabsContent>
    </Tabs>
  );
}

// ── Labels / order / visibility of fixed codes ───────────────────────────────

function EntriesPanel({ kind, entries, title }: { kind: ContentKind; entries: CatalogEntry[]; title: string }) {
  const t = useTranslations('admin');
  const tc = useTranslations('common');
  const qc = useQueryClient();
  const onError = useErrorToast();
  const [editing, setEditing] = useState<CatalogEntry | null>(null);
  const [label, setLabel] = useState<Labels>({ fr: '', ar: '', en: '' });
  const [order, setOrder] = useState('0');
  const update = useMutation({
    mutationFn: (input: { code: string; body: Record<string, unknown> }) => api.patch(`/admin/content/items/${kind}/${input.code}`, input.body),
    onSuccess: () => {
      toast.success(t('content.saved'));
      setEditing(null);
      void qc.invalidateQueries({ queryKey: KEY });
    },
    onError,
  });
  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-lg font-bold">{title}</h2>
        <p className="text-sm text-muted-foreground">{t('content.fixedCodes')}</p>
      </div>
      <div className="overflow-x-auto rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('content.code')}</TableHead>
              <TableHead>FR</TableHead>
              <TableHead>AR</TableHead>
              <TableHead>EN</TableHead>
              <TableHead className="text-end">{t('content.order')}</TableHead>
              <TableHead>{t('content.visible')}</TableHead>
              <TableHead className="text-end">{tc('actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.map((e) => (
              <TableRow key={e.code} className={e.active ? '' : 'opacity-60'}>
                <TableCell className="font-mono text-xs">{e.code}</TableCell>
                <TableCell>{e.label.fr}</TableCell>
                <TableCell dir="rtl">{e.label.ar}</TableCell>
                <TableCell>{e.label.en}</TableCell>
                <TableCell className="ltr-nums text-end">{e.sortOrder}</TableCell>
                <TableCell>
                  <Switch
                    checked={e.active}
                    aria-label={`${t('content.visible')} ${e.label.fr}`}
                    onCheckedChange={(v) => update.mutate({ code: e.code, body: { active: v } })}
                  />
                </TableCell>
                <TableCell className="text-end">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setLabel(e.label);
                      setOrder(String(e.sortOrder));
                      setEditing(e);
                    }}
                  >
                    {tc('edit')}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? `${tc('edit')} · ${editing.code}` : ''}</DialogTitle>
          </DialogHeader>
          <form
            className="space-y-3"
            onSubmit={(ev) => {
              ev.preventDefault();
              if (editing) update.mutate({ code: editing.code, body: { label, sortOrder: Number.parseInt(order, 10) || 0 } });
            }}
          >
            {(['fr', 'ar', 'en'] as const).map((l) => (
              <FormField key={l} label={l.toUpperCase()} required>
                <Input value={label[l]} dir={l === 'ar' ? 'rtl' : 'ltr'} maxLength={80} onChange={(ev) => setLabel((x) => ({ ...x, [l]: ev.target.value }))} />
              </FormField>
            ))}
            <FormField label={t('content.order')}>
              <Input inputMode="numeric" className="ltr-nums" value={order} onChange={(ev) => setOrder(ev.target.value)} />
            </FormField>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
                {tc('cancel')}
              </Button>
              <Button type="submit" loading={update.isPending} disabled={!label.fr.trim() || !label.ar.trim() || !label.en.trim()}>
                {tc('save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}

// ── Neighborhoods ────────────────────────────────────────────────────────────

interface HoodForm {
  id: string | null;
  governorate: string;
  city: string;
  name: string;
  nameAr: string;
  lat: string;
  lng: string;
  active: boolean;
}

const emptyHood = (governorate: string): HoodForm => ({ id: null, governorate, city: '', name: '', nameAr: '', lat: '', lng: '', active: true });

function NeighborhoodsPanel({ neighborhoods, governorates }: { neighborhoods: CatalogNeighborhood[]; governorates: CatalogEntry[] }) {
  const t = useTranslations('admin');
  const tc = useTranslations('common');
  const fmt = useGrowthFormat();
  const qc = useQueryClient();
  const onError = useErrorToast();
  const [gov, setGov] = useState('tunis');
  const [q, setQ] = useState('');
  const [form, setForm] = useState<HoodForm | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [deleting, setDeleting] = useState<CatalogNeighborhood | null>(null);

  const rows = useMemo(
    () =>
      neighborhoods.filter(
        (n) => (gov === '' || n.governorate === gov) && (q.trim() === '' || `${n.name} ${n.city} ${n.nameAr ?? ''}`.toLowerCase().includes(q.trim().toLowerCase())),
      ),
    [neighborhoods, gov, q],
  );
  const govLabel = (code: string) => {
    const e = governorates.find((g) => g.code === code);
    return e ? (fmt.locale === 'ar' ? e.label.ar : fmt.locale === 'en' ? e.label.en : e.label.fr) : fmt.governorate(code);
  };

  const done = (msg: string) => {
    toast.success(msg);
    setForm(null);
    setDeleting(null);
    setErrors({});
    void qc.invalidateQueries({ queryKey: KEY });
  };
  const save = useMutation({
    mutationFn: (f: HoodForm) => {
      const body = {
        governorate: f.governorate,
        city: f.city.trim(),
        name: f.name.trim(),
        nameAr: f.nameAr.trim() || null,
        lat: Number(f.lat.replace(',', '.')),
        lng: Number(f.lng.replace(',', '.')),
        active: f.active,
      };
      return f.id ? api.patch(`/admin/content/neighborhoods/${f.id}`, body) : api.post('/admin/content/neighborhoods', body);
    },
    onSuccess: () => done(t('content.saved')),
    onError: (e) => {
      if (isApiClientError(e)) setErrors(e.fieldErrors);
      onError(e);
    },
  });
  const toggle = useMutation({
    mutationFn: (n: CatalogNeighborhood) => api.patch(`/admin/content/neighborhoods/${n.id}`, { active: !n.active }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }),
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete<{ venuesUsingIt: number }>(`/admin/content/neighborhoods/${id}`),
    onSuccess: () => done(t('content.deleted')),
    onError,
  });

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">{t('content.neighborhoods')}</h2>
          <p className="text-sm text-muted-foreground">{t('content.neighborhoodsHelp')}</p>
        </div>
        <Button onClick={() => setForm(emptyHood(gov || 'tunis'))}>{t('content.addNeighborhood')}</Button>
      </div>
      <div className="flex flex-wrap gap-3">
        <FormField label={t('venues.governorate')}>
          <NativeSelect value={gov} onChange={(e) => setGov(e.target.value)}>
            <option value="">{tc('all')}</option>
            {GOVERNORATES.map((g) => (
              <option key={g.code} value={g.code}>
                {govLabel(g.code)}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField label={tc('search')}>
          <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} />
        </FormField>
      </div>
      {rows.length === 0 ? (
        <EmptyState title={t('content.noNeighborhoods')} />
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{tc('name')}</TableHead>
                <TableHead>AR</TableHead>
                <TableHead>{t('venues.city')}</TableHead>
                <TableHead>{t('venues.governorate')}</TableHead>
                <TableHead>{t('content.coordinates')}</TableHead>
                <TableHead>{t('content.visible')}</TableHead>
                <TableHead className="text-end">{tc('actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((n) => (
                <TableRow key={n.id ?? n.slug} className={n.active ? '' : 'opacity-60'}>
                  <TableCell className="font-medium">{n.name}</TableCell>
                  <TableCell dir="rtl">{n.nameAr}</TableCell>
                  <TableCell>{n.city}</TableCell>
                  <TableCell>{govLabel(n.governorate)}</TableCell>
                  <TableCell className="ltr-nums text-xs text-muted-foreground">
                    {n.lat.toFixed(4)}, {n.lng.toFixed(4)}
                  </TableCell>
                  <TableCell>
                    {n.id ? (
                      <Switch checked={n.active} aria-label={`${t('content.visible')} ${n.name}`} onCheckedChange={() => toggle.mutate(n)} />
                    ) : (
                      <Badge variant="neutral">{t('content.default')}</Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={!n.id}
                        onClick={() =>
                          setForm({ id: n.id, governorate: n.governorate, city: n.city, name: n.name, nameAr: n.nameAr ?? '', lat: String(n.lat), lng: String(n.lng), active: n.active })
                        }
                      >
                        {tc('edit')}
                      </Button>
                      <Button size="sm" variant="ghost" className="text-destructive" disabled={!n.id} onClick={() => setDeleting(n)}>
                        {tc('delete')}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={form !== null} onOpenChange={(open) => !open && setForm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{form?.id ? t('content.editNeighborhood') : t('content.addNeighborhood')}</DialogTitle>
          </DialogHeader>
          {form ? (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                save.mutate(form);
              }}
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label={tc('name')} error={errors.name} required>
                  <Input value={form.name} maxLength={80} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                </FormField>
                <FormField label={`${tc('name')} AR`} error={errors.nameAr}>
                  <Input dir="rtl" value={form.nameAr} maxLength={80} onChange={(e) => setForm({ ...form, nameAr: e.target.value })} />
                </FormField>
                <FormField label={t('venues.governorate')} error={errors.governorate} required>
                  <NativeSelect value={form.governorate} onChange={(e) => setForm({ ...form, governorate: e.target.value })}>
                    {GOVERNORATES.map((g) => (
                      <option key={g.code} value={g.code}>
                        {govLabel(g.code)}
                      </option>
                    ))}
                  </NativeSelect>
                </FormField>
                <FormField label={t('venues.city')} error={errors.city} required>
                  <Input value={form.city} maxLength={80} onChange={(e) => setForm({ ...form, city: e.target.value })} />
                </FormField>
                <FormField label={t('venues.lat')} error={errors.lat} required>
                  <Input inputMode="decimal" className="ltr-nums" value={form.lat} onChange={(e) => setForm({ ...form, lat: e.target.value })} placeholder="36.8325" />
                </FormField>
                <FormField label={t('venues.lng')} error={errors.lng} required>
                  <Input inputMode="decimal" className="ltr-nums" value={form.lng} onChange={(e) => setForm({ ...form, lng: e.target.value })} placeholder="10.2335" />
                </FormField>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={form.active} onCheckedChange={(v) => setForm({ ...form, active: v === true })} />
                {t('content.visible')}
              </label>
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setForm(null)}>
                  {tc('cancel')}
                </Button>
                <Button type="submit" loading={save.isPending}>
                  {tc('save')}
                </Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t('content.deleteNeighborhood', { name: deleting?.name ?? '' })}
        description={t('content.deleteNeighborhoodHelp')}
        confirmLabel={tc('delete')}
        destructive
        loading={remove.isPending}
        onConfirm={() => deleting?.id && remove.mutate(deleting.id)}
      />
    </section>
  );
}

// ── Ramadan ──────────────────────────────────────────────────────────────────

function RamadanPanel({ periods }: { periods: CatalogRamadan[] }) {
  const t = useTranslations('admin');
  const tc = useTranslations('common');
  const fmt = useGrowthFormat();
  const qc = useQueryClient();
  const onError = useErrorToast();
  const nextYear = (periods.at(-1)?.year ?? new Date().getFullYear()) + 1;
  const [form, setForm] = useState<CatalogRamadan | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [deleting, setDeleting] = useState<number | null>(null);
  const save = useMutation({
    mutationFn: (f: CatalogRamadan) => api.put('/admin/content/ramadan', f),
    onSuccess: () => {
      toast.success(t('content.saved'));
      setForm(null);
      setErrors({});
      void qc.invalidateQueries({ queryKey: KEY });
    },
    onError: (e) => {
      if (isApiClientError(e)) setErrors(e.fieldErrors);
      onError(e);
    },
  });
  const remove = useMutation({
    mutationFn: (year: number) => api.delete(`/admin/content/ramadan/${year}`),
    onSuccess: () => {
      toast.success(t('content.deleted'));
      setDeleting(null);
      void qc.invalidateQueries({ queryKey: KEY });
    },
    onError,
  });
  const days = (p: CatalogRamadan) => Math.round((Date.parse(p.end) - Date.parse(p.start)) / 86_400_000) + 1;

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">{t('content.ramadan')}</h2>
          <p className="text-sm text-muted-foreground">{t('content.ramadanHelp')}</p>
        </div>
        <Button onClick={() => setForm({ year: nextYear, start: `${nextYear}-01-01`, end: `${nextYear}-01-30`, approximate: true })}>
          {t('content.addRamadan')}
        </Button>
      </div>
      {periods.length === 0 ? (
        <EmptyState title={t('content.noRamadan')} />
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('content.year')}</TableHead>
                <TableHead>{t('content.start')}</TableHead>
                <TableHead>{t('content.end')}</TableHead>
                <TableHead>{t('content.days')}</TableHead>
                <TableHead>{tc('status')}</TableHead>
                <TableHead className="text-end">{tc('actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {periods.map((p) => (
                <TableRow key={p.year}>
                  <TableCell className="ltr-nums font-semibold">{p.year}</TableCell>
                  <TableCell className="ltr-nums">{fmt.date(`${p.start}T12:00:00Z`)}</TableCell>
                  <TableCell className="ltr-nums">{fmt.date(`${p.end}T12:00:00Z`)}</TableCell>
                  <TableCell className="ltr-nums">{days(p)}</TableCell>
                  <TableCell>
                    {p.approximate ? <Badge variant="warning">{t('content.approximate')}</Badge> : <Badge variant="success">{t('content.confirmed')}</Badge>}
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <Button size="sm" variant="ghost" onClick={() => setForm(p)}>
                        {tc('edit')}
                      </Button>
                      <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setDeleting(p.year)}>
                        {tc('delete')}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <p className="text-xs text-muted-foreground">{t('content.ramadanApprox')}</p>

      <Dialog open={form !== null} onOpenChange={(open) => !open && setForm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('content.ramadanFor', { year: form?.year ?? '' })}</DialogTitle>
          </DialogHeader>
          {form ? (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                save.mutate(form);
              }}
            >
              <div className="grid gap-3 sm:grid-cols-3">
                <FormField label={t('content.year')} error={errors.year} required>
                  <Input inputMode="numeric" className="ltr-nums" value={form.year} onChange={(e) => setForm({ ...form, year: Number.parseInt(e.target.value, 10) || 0 })} />
                </FormField>
                <FormField label={t('content.start')} error={errors.start ? t('content.invalidDates') : undefined} required>
                  <Input type="date" className="ltr-nums" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} />
                </FormField>
                <FormField label={t('content.end')} error={errors.end ? t('content.invalidDates') : undefined} required>
                  <Input type="date" className="ltr-nums" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} />
                </FormField>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={form.approximate} onCheckedChange={(v) => setForm({ ...form, approximate: v === true })} />
                {t('content.approximateLabel')}
              </label>
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setForm(null)}>
                  {tc('cancel')}
                </Button>
                <Button type="submit" loading={save.isPending}>
                  {tc('save')}
                </Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t('content.deleteRamadan', { year: deleting ?? '' })}
        description={t('content.deleteRamadanHelp')}
        confirmLabel={tc('delete')}
        destructive
        loading={remove.isPending}
        onConfirm={() => deleting !== null && remove.mutate(deleting)}
      />
    </section>
  );
}
