'use client';

import { useQuery } from '@tanstack/react-query';
import { EVENT_CATEGORY_LABELS, addDaysToLocalDate, formatTimeHM, labelOf, toLocalDate, type Locale } from '@ordery/shared';
import { Badge, Button, ErrorState, Skeleton, Tabs, TabsList, TabsTrigger, cn } from '@ordery/ui';
import { ChevronLeft, ChevronRight, Moon } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { dashKeys } from '@/components/dashboard/hooks';
import type { CalendarFeedDto } from '@/components/dashboard/types';
import { api } from '@/lib/api-client';

/** Weekday (0 = Sunday) of a local `YYYY-MM-DD` date. */
function weekdayOf(date: string): number {
  return new Date(`${date}T12:00:00Z`).getUTCDay();
}
/** Monday of the week containing `date`. */
function mondayOf(date: string): string {
  return addDaysToLocalDate(date, -((weekdayOf(date) + 6) % 7));
}
function firstOfMonth(date: string): string {
  return `${date.slice(0, 7)}-01`;
}
function addMonths(date: string, n: number): string {
  const [y, m] = date.split('-').map(Number) as [number, number];
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}-01`;
}

interface DayInfo {
  special: CalendarFeedDto['specialHours'][number] | undefined;
  ramadan: CalendarFeedDto['ramadan'][number] | undefined;
  events: CalendarFeedDto['events'];
}

/** Month / week calendar of special hours, Ramadan days and event occurrences (spec §6.3). */
export function VenueCalendar({ venueId, today }: { venueId: string; today: string }) {
  const t = useTranslations('dashboard');
  const tg = useTranslations();
  const tc = useTranslations('common');
  const locale = useLocale() as Locale;
  const [mode, setMode] = useState<'month' | 'week'>('month');
  const [anchor, setAnchor] = useState(today);

  const start = mode === 'month' ? mondayOf(firstOfMonth(anchor)) : mondayOf(anchor);
  const days = mode === 'month' ? 42 : 7;
  const end = addDaysToLocalDate(start, days - 1);
  const feed = useQuery({
    queryKey: dashKeys.calendar(venueId, start, end),
    queryFn: () => api.get<CalendarFeedDto>(`/biz/venues/${venueId}/calendar`, { query: { from: start, to: end } }),
  });

  const info = (date: string): DayInfo => ({
    special: feed.data?.specialHours.find((s) => s.date === date),
    ramadan: feed.data?.ramadan.find((r) => r.start <= date && date <= r.end),
    events: (feed.data?.events ?? []).filter((e) => toLocalDate(new Date(e.startsAt)) === date),
  });

  const dates = Array.from({ length: days }, (_, i) => addDaysToLocalDate(start, i));
  const month = anchor.slice(0, 7);
  const title =
    mode === 'month'
      ? new Date(`${firstOfMonth(anchor)}T12:00:00Z`).toLocaleDateString(locale === 'ar' ? 'ar-TN' : `${locale}-TN`, {
          month: 'long',
          year: 'numeric',
          timeZone: 'UTC',
        })
      : `${start} → ${end}`;

  const step = (n: number) => setAnchor(mode === 'month' ? addMonths(firstOfMonth(anchor), n) : addDaysToLocalDate(anchor, 7 * n));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="icon-sm" aria-label={tc('previous')} onClick={() => step(-1)}>
          <ChevronLeft className="rtl-flip" aria-hidden="true" />
        </Button>
        <Button variant="outline" size="icon-sm" aria-label={tc('next')} onClick={() => step(1)}>
          <ChevronRight className="rtl-flip" aria-hidden="true" />
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setAnchor(today)}>
          {tc('today')}
        </Button>
        <h3 className="ltr-nums flex-1 text-lg font-bold capitalize" aria-live="polite">
          {title}
        </h3>
        <Tabs value={mode} onValueChange={(v) => setMode(v as 'month' | 'week')}>
          <TabsList>
            <TabsTrigger value="month">{t('hours.month')}</TabsTrigger>
            <TabsTrigger value="week">{t('hours.week')}</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {feed.isError ? <ErrorState title={t('ui.loadError')} /> : null}
      {feed.isLoading ? <Skeleton className="h-96 w-full" /> : null}

      {feed.data && mode === 'month' ? (
        <div className="overflow-x-auto">
          <div className="grid min-w-[42rem] grid-cols-7 gap-px overflow-hidden rounded-xl border bg-border" role="grid" aria-label={title}>
            {[1, 2, 3, 4, 5, 6, 0].map((d) => (
              <div key={d} role="columnheader" className="bg-muted p-2 text-center text-xs font-semibold">
                {tg(`weekdays.short.${d}`)}
              </div>
            ))}
            {dates.map((date) => {
              const day = info(date);
              return (
                <div
                  key={date}
                  role="gridcell"
                  className={cn('min-h-24 space-y-1 bg-card p-1.5 text-xs', date.slice(0, 7) !== month && 'bg-muted/40 text-muted-foreground', date === today && 'ring-2 ring-inset ring-primary')}
                >
                  <p className="ltr-nums font-bold">{Number(date.slice(8))}</p>
                  {day.ramadan ? (
                    <p className="flex items-center gap-1 text-secondary">
                      <Moon className="size-3" aria-hidden="true" />
                      {day.ramadan.hours ? <span className="ltr-nums">{day.ramadan.hours.opens}–{day.ramadan.hours.closes}</span> : t('hours.ramadan')}
                    </p>
                  ) : null}
                  {day.special ? (
                    <Badge variant={day.special.closed ? 'destructive' : 'warning'} className="max-w-full truncate">
                      {day.special.closed ? t('hours.closed') : `${day.special.opens}–${day.special.closes}`}
                    </Badge>
                  ) : null}
                  {day.events.slice(0, 3).map((e) => (
                    <p key={`${e.eventId}-${e.startsAt}`} className={cn('truncate rounded bg-primary/10 px-1 text-primary', e.status !== 'published' && 'opacity-60')}>
                      <span className="ltr-nums">{formatTimeHM(new Date(e.startsAt))}</span> {e.title}
                    </p>
                  ))}
                  {day.events.length > 3 ? <p className="text-muted-foreground">+{day.events.length - 3}</p> : null}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {feed.data && mode === 'week' ? (
        <ol className="grid gap-2 md:grid-cols-7">
          {dates.map((date) => {
            const day = info(date);
            return (
              <li key={date} className={cn('min-h-40 space-y-2 rounded-xl border bg-card p-2 text-sm', date === today && 'border-primary')}>
                <p className="font-bold">
                  {tg(`weekdays.short.${weekdayOf(date)}`)} <span className="ltr-nums">{date.slice(8)}/{date.slice(5, 7)}</span>
                </p>
                {day.ramadan ? (
                  <p className="flex items-center gap-1 text-xs text-secondary">
                    <Moon className="size-3" aria-hidden="true" />
                    {t('hours.ramadan')}
                    {day.ramadan.hours ? <span className="ltr-nums">· {day.ramadan.hours.opens}–{day.ramadan.hours.closes}</span> : null}
                  </p>
                ) : null}
                {day.special ? (
                  <div className="rounded-lg bg-warning/15 p-1.5 text-xs">
                    <p className="font-semibold">{day.special.closed ? t('hours.closed') : `${day.special.opens}–${day.special.closes}`}</p>
                    {day.special.note ? <p>{day.special.note}</p> : null}
                  </div>
                ) : null}
                {day.events.map((e) => (
                  <div key={`${e.eventId}-${e.startsAt}`} className="rounded-lg bg-primary/10 p-1.5 text-xs">
                    <p className="ltr-nums font-semibold">
                      {formatTimeHM(new Date(e.startsAt))}–{formatTimeHM(new Date(e.endsAt))}
                    </p>
                    <p>{e.title}</p>
                    <p className="text-muted-foreground">
                      {labelOf(EVENT_CATEGORY_LABELS[e.category as keyof typeof EVENT_CATEGORY_LABELS], locale)}
                      {e.status !== 'published' ? ` · ${t(`eventsUi.status.${e.status}`)}` : ''}
                    </p>
                  </div>
                ))}
              </li>
            );
          })}
        </ol>
      ) : null}
      <p className="flex flex-wrap gap-3 text-xs text-muted-foreground">
        <span className="flex items-center gap-1">
          <span className="size-3 rounded bg-warning/40" aria-hidden="true" />
          {t('hours.special')}
        </span>
        <span className="flex items-center gap-1">
          <span className="size-3 rounded bg-primary/20" aria-hidden="true" />
          {t('events.title')}
        </span>
        <span className="flex items-center gap-1">
          <Moon className="size-3 text-secondary" aria-hidden="true" />
          {t('hours.ramadan')}
        </span>
      </p>
    </div>
  );
}
