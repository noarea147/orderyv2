'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { addDaysToLocalDate } from '@ordery/shared';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  ErrorState,
  FormError,
  FormField,
  Input,
  Skeleton,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
} from '@ordery/ui';
import { CalendarPlus, Moon, Pencil, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { ConfirmDialog } from '@/components/dashboard/confirm-dialog';
import { dashKeys, useDashMutation, useErrorMessage } from '@/components/dashboard/hooks';
import type { HoursDto, PeriodDto, RamadanDto, RangeDto, SpecialDto } from '@/components/dashboard/types';
import { WeeklyHoursEditor, normalizeWeekly, weeklyIsValid } from '@/components/dashboard/weekly-hours-editor';
import { api } from '@/lib/api-client';
import { VenueCalendar } from './venue-calendar';

/** Fixed-date Tunisian public holidays (religious holidays move every year and are added by hand). */
const HOLIDAYS: { md: string; key: string }[] = [
  { md: '01-01', key: 'newYear' },
  { md: '03-20', key: 'independence' },
  { md: '04-09', key: 'martyrs' },
  { md: '05-01', key: 'labour' },
  { md: '07-25', key: 'republic' },
  { md: '08-13', key: 'women' },
  { md: '10-15', key: 'evacuation' },
  { md: '12-17', key: 'revolution' },
];

function formatDate(date: string, locale: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString(locale === 'ar' ? 'ar-TN' : `${locale}-TN`, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function HoursScreen({ venueId, today }: { venueId: string; today: string }) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const hours = useQuery({
    queryKey: dashKeys.hours(venueId),
    queryFn: () => api.get<HoursDto>(`/biz/venues/${venueId}/hours`),
  });

  if (hours.isLoading) return <Skeleton className="h-96 w-full" />;
  if (hours.isError || !hours.data) {
    return <ErrorState title={t('ui.loadError')} description={errorMessage(hours.error)} action={<Button onClick={() => void hours.refetch()}>{tc('retry')}</Button>} />;
  }

  return (
    <Tabs defaultValue="weekly" className="space-y-4">
      <TabsList className="h-auto flex-wrap">
        <TabsTrigger value="weekly">{t('hours.weekly')}</TabsTrigger>
        <TabsTrigger value="special">
          {t('hours.special')}
          {hours.data.special.length > 0 ? <Badge variant="secondary" className="ms-1">{hours.data.special.length}</Badge> : null}
        </TabsTrigger>
        <TabsTrigger value="ramadan">{t('hours.ramadan')}</TabsTrigger>
        <TabsTrigger value="calendar">{t('hours.calendar')}</TabsTrigger>
      </TabsList>
      <TabsContent value="weekly">
        <WeeklyTab venueId={venueId} weekly={hours.data.weekly} />
      </TabsContent>
      <TabsContent value="special">
        <SpecialTab venueId={venueId} special={hours.data.special} today={today} />
      </TabsContent>
      <TabsContent value="ramadan">
        <RamadanTab venueId={venueId} ramadan={hours.data.ramadan} periods={hours.data.ramadanPeriods} today={today} />
      </TabsContent>
      <TabsContent value="calendar">
        <Card>
          <CardContent className="p-4">
            <VenueCalendar venueId={venueId} today={today} />
          </CardContent>
        </Card>
      </TabsContent>
    </Tabs>
  );
}

// ── Weekly ──────────────────────────────────────────────────────────────────

function WeeklyTab({ venueId, weekly }: { venueId: string; weekly: RangeDto[] }) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const [draft, setDraft] = useState<RangeDto[] | null>(null);
  const value = draft ?? weekly;
  const save = useDashMutation({
    mutationFn: (ranges: RangeDto[]) => api.put<HoursDto>(`/biz/venues/${venueId}/hours`, { ranges: normalizeWeekly(ranges) }),
    success: tc('saved'),
    onSuccess: () => setDraft(null),
    invalidate: [dashKeys.hours(venueId), dashKeys.checklist(venueId), dashKeys.overview(venueId)],
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('hours.weekly')}</CardTitle>
        <CardDescription>{t('hoursUi.weeklyHint')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <WeeklyHoursEditor value={value} onChange={setDraft} />
        <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-2 bg-card py-2">
          {draft ? <span className="me-auto text-sm font-semibold text-warning-foreground">{t('ui.unsaved')}</span> : null}
          {draft ? (
            <Button variant="ghost" onClick={() => setDraft(null)}>
              {t('ui.discard')}
            </Button>
          ) : null}
          <Button disabled={!draft || !weeklyIsValid(value)} loading={save.isPending} onClick={() => save.mutate(value)}>
            {t('ui.saveChanges')}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

// ── Special dates ────────────────────────────────────────────────────────────

interface SpecialForm {
  id: string | null;
  date: string;
  closed: boolean;
  opens: string;
  closes: string;
  note: string;
}

function SpecialTab({ venueId, special, today }: { venueId: string; special: SpecialDto[]; today: string }) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const te = useTranslations('errors');
  const locale = useLocale();
  const queryClient = useQueryClient();
  const errorMessage = useErrorMessage();
  const empty: SpecialForm = { id: null, date: addDaysToLocalDate(today, 1), closed: true, opens: '09:00', closes: '18:00', note: '' };
  const [form, setForm] = useState<SpecialForm>(empty);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [toDelete, setToDelete] = useState<SpecialDto | null>(null);
  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: dashKeys.hours(venueId) }),
      queryClient.invalidateQueries({ queryKey: ['biz', venueId, 'calendar'] }),
    ]);

  const remove = useDashMutation({
    mutationFn: (id: string) => api.delete(`/biz/special-hours/${id}`),
    onSuccess: () => setToDelete(null),
    invalidate: [dashKeys.hours(venueId), ['biz', venueId, 'calendar']],
  });

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!form.date) {
      setError(te('required'));
      return;
    }
    const body = {
      date: form.date,
      closed: form.closed,
      opens: form.closed ? null : form.opens,
      closes: form.closed ? null : form.closes,
      note: form.note.trim() || null,
    };
    setSaving(true);
    setError(null);
    try {
      if (form.id) await api.put(`/biz/special-hours/${form.id}`, body);
      else await api.post(`/biz/venues/${venueId}/special-hours`, body);
      toast.success(tc('saved'));
      setForm(empty);
      await invalidate();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const year = Number(today.slice(0, 4));
  const suggestions = HOLIDAYS.map((h) => {
    const thisYear = `${year}-${h.md}`;
    return { ...h, date: thisYear >= today ? thisYear : `${year + 1}-${h.md}` };
  })
    .filter((h) => !special.some((s) => s.date === h.date))
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 4);

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{form.id ? tc('edit') : t('hours.addSpecial')}</CardTitle>
          <CardDescription>{t('hoursUi.specialHint')}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="space-y-4" noValidate>
            <FormField label={tc('date')} required>
              <Input type="date" className="ltr-nums" min={today} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
            </FormField>
            <label className="flex min-h-10 items-center gap-2 text-sm font-semibold">
              <Checkbox checked={form.closed} onCheckedChange={(v) => setForm({ ...form, closed: v === true })} />
              {t('hours.specialClosed')}
            </label>
            {!form.closed ? (
              <div className="grid grid-cols-2 gap-3">
                <FormField label={t('hoursUi.opens')}>
                  <Input type="time" className="ltr-nums" value={form.opens} onChange={(e) => setForm({ ...form, opens: e.target.value })} />
                </FormField>
                <FormField label={t('hoursUi.closes')} hint={form.closes <= form.opens ? t('hours.closesAfterMidnight') : undefined}>
                  <Input type="time" className="ltr-nums" value={form.closes} onChange={(e) => setForm({ ...form, closes: e.target.value })} />
                </FormField>
              </div>
            ) : null}
            <FormField label={t('hours.specialNote')} optionalLabel={tc('optional')}>
              <Input value={form.note} maxLength={160} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            </FormField>
            <FormError>{error}</FormError>
            <div className="flex justify-end gap-2">
              {form.id ? (
                <Button type="button" variant="ghost" onClick={() => setForm(empty)}>
                  {tc('cancel')}
                </Button>
              ) : null}
              <Button type="submit" loading={saving}>
                {tc('save')}
              </Button>
            </div>
          </form>
          {suggestions.length > 0 && !form.id ? (
            <div className="mt-4 space-y-2 border-t pt-4">
              <p className="text-sm font-semibold">{t('hoursUi.holidays')}</p>
              <div className="flex flex-wrap gap-2">
                {suggestions.map((h) => (
                  <Button
                    key={h.key}
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setForm({ ...empty, date: h.date, note: t(`hoursUi.holiday.${h.key}`) })}
                  >
                    <CalendarPlus aria-hidden="true" />
                    {t(`hoursUi.holiday.${h.key}`)} · <span className="ltr-nums">{h.date.slice(8)}/{h.date.slice(5, 7)}</span>
                  </Button>
                ))}
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('hoursUi.upcomingSpecial')}</CardTitle>
        </CardHeader>
        <CardContent>
          {special.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('hoursUi.noSpecial')}</p>
          ) : (
            <ul className="divide-y">
              {special.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-2 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{formatDate(s.date, locale)}</p>
                    <p className="text-sm text-muted-foreground">
                      {s.closed ? t('hours.closed') : <span className="ltr-nums">{s.opens} – {s.closes}</span>}
                      {s.note ? ` · ${s.note}` : ''}
                    </p>
                  </div>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={tc('edit')}
                    onClick={() => setForm({ id: s.id, date: s.date, closed: s.closed, opens: s.opens ?? '09:00', closes: s.closes ?? '18:00', note: s.note ?? '' })}
                  >
                    <Pencil aria-hidden="true" />
                  </Button>
                  <Button size="icon-sm" variant="ghost" aria-label={tc('delete')} onClick={() => setToDelete(s)}>
                    <Trash2 aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <ConfirmDialog
        open={Boolean(toDelete)}
        onOpenChange={(open) => !open && setToDelete(null)}
        title={t('hoursUi.deleteSpecial', { date: toDelete ? formatDate(toDelete.date, locale) : '' })}
        confirmLabel={tc('delete')}
        loading={remove.isPending}
        onConfirm={() => toDelete && remove.mutate(toDelete.id)}
      />
    </div>
  );
}

// ── Ramadan ──────────────────────────────────────────────────────────────────

function RamadanTab({ venueId, ramadan, periods, today }: { venueId: string; ramadan: RamadanDto[]; periods: PeriodDto[]; today: string }) {
  const t = useTranslations('dashboard');
  const relevant = periods.filter((p) => p.end >= today).slice(0, 2);
  if (relevant.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('hoursUi.noRamadanDates')}</p>;
  }
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {relevant.map((period) => (
        <RamadanCard key={period.year} venueId={venueId} period={period} schedule={ramadan.find((r) => r.year === period.year) ?? null} />
      ))}
    </div>
  );
}

function RamadanCard({ venueId, period, schedule }: { venueId: string; period: PeriodDto; schedule: RamadanDto | null }) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const locale = useLocale();
  const [enabled, setEnabled] = useState(Boolean(schedule));
  const [opens, setOpens] = useState(schedule?.opens ?? '20:00');
  const [closes, setCloses] = useState(schedule?.closes ?? '02:00');
  const [note, setNote] = useState(schedule?.note ?? '');
  const keys = [dashKeys.hours(venueId), ['biz', venueId, 'calendar']];
  const save = useDashMutation({
    mutationFn: () => api.put(`/biz/venues/${venueId}/ramadan`, { year: period.year, opens, closes, note: note.trim() || null }),
    success: tc('saved'),
    invalidate: keys,
  });
  const remove = useDashMutation({
    mutationFn: () => api.delete(`/biz/venues/${venueId}/ramadan/${period.year}`),
    success: tc('saved'),
    invalidate: keys,
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Moon className="size-4 text-secondary" aria-hidden="true" />
          {t('hoursUi.ramadanYear', { year: period.year })}
        </CardTitle>
        <CardDescription>
          {t('hours.ramadanHint', { start: formatDate(period.start, locale), end: formatDate(period.end, locale) })}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <label className="flex min-h-11 items-center justify-between gap-3 rounded-xl border px-3 text-sm font-semibold">
          {t('hours.ramadanEnable')}
          <Switch
            checked={enabled}
            onCheckedChange={(v) => {
              setEnabled(v);
              if (!v && schedule) remove.mutate(undefined);
            }}
          />
        </label>
        {enabled ? (
          <>
            <div className="grid grid-cols-2 gap-3">
              <FormField label={t('hoursUi.opens')}>
                <Input type="time" className="ltr-nums" value={opens} onChange={(e) => setOpens(e.target.value)} />
              </FormField>
              <FormField label={t('hoursUi.closes')} hint={closes <= opens ? t('hours.closesAfterMidnight') : undefined}>
                <Input type="time" className="ltr-nums" value={closes} onChange={(e) => setCloses(e.target.value)} />
              </FormField>
            </div>
            <FormField label={t('hours.specialNote')} optionalLabel={tc('optional')} hint={t('hoursUi.ramadanNoteHint')}>
              <Input value={note} maxLength={160} onChange={(e) => setNote(e.target.value)} />
            </FormField>
            <div className="flex justify-end">
              <Button loading={save.isPending} onClick={() => save.mutate(undefined)}>
                {tc('save')}
              </Button>
            </div>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
