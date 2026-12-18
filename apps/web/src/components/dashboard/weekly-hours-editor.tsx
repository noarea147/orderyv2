'use client';

import { findOverlappingDays, isTimeHM, timeToMinutes } from '@ordery/shared';
import { Badge, Button, Input, Switch, cn } from '@ordery/ui';
import { Copy, Moon, Plus, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { RangeDto } from './types';

/** Monday first (Tunisian week), weekday codes 0 = Sunday. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

/** A range closes after midnight when its closing time is not after its opening time. */
export function withNextDay(range: Omit<RangeDto, 'closesNextDay'> & { closesNextDay?: boolean }): RangeDto {
  const next =
    isTimeHM(range.opens) && isTimeHM(range.closes)
      ? timeToMinutes(range.closes) <= timeToMinutes(range.opens)
      : false;
  return { ...range, closesNextDay: next };
}

/** Ranges ready for `PUT /biz/venues/:id/hours` (sorted, `closesNextDay` derived). */
export function normalizeWeekly(ranges: RangeDto[]): RangeDto[] {
  return ranges
    .map((r) => withNextDay({ weekday: r.weekday, opens: r.opens, closes: r.closes }))
    .sort((a, b) => a.weekday - b.weekday || timeToMinutes(a.opens) - timeToMinutes(b.opens));
}

export function weeklyIsValid(ranges: RangeDto[]): boolean {
  return ranges.every((r) => isTimeHM(r.opens) && isTimeHM(r.closes)) && findOverlappingDays(normalizeWeekly(ranges)).length === 0;
}

export interface WeeklyHoursEditorProps {
  value: RangeDto[];
  onChange: (value: RangeDto[]) => void;
  disabled?: boolean;
}

/**
 * Weekly opening-hours grid: open / closed per day, several ranges per day, ranges that close
 * after midnight (detected automatically, shown with a moon badge) and "copy to all days".
 */
export function WeeklyHoursEditor({ value, onChange, disabled }: WeeklyHoursEditorProps) {
  const t = useTranslations('dashboard');
  const tg = useTranslations();
  const overlapping = new Set(
    findOverlappingDays(normalizeWeekly(value.filter((r) => isTimeHM(r.opens) && isTimeHM(r.closes)))),
  );

  function setDay(weekday: number, ranges: Omit<RangeDto, 'weekday' | 'closesNextDay'>[]) {
    onChange([
      ...value.filter((r) => r.weekday !== weekday),
      ...ranges.map((r) => withNextDay({ ...r, weekday })),
    ]);
  }

  function copyToAll(weekday: number) {
    const source = value.filter((r) => r.weekday === weekday);
    onChange(WEEK_ORDER.flatMap((day) => source.map((r) => withNextDay({ ...r, id: undefined, weekday: day }))));
  }

  return (
    <div className="divide-y rounded-xl border">
      {WEEK_ORDER.map((weekday) => {
        const ranges = value.filter((r) => r.weekday === weekday);
        const open = ranges.length > 0;
        const dayName = tg(`weekdays.long.${weekday}`);
        return (
          <div
            key={weekday}
            className={cn('flex flex-col gap-3 p-3 sm:flex-row sm:items-start', overlapping.has(weekday) && 'bg-destructive/5')}
          >
            <div className="flex min-h-11 items-center gap-3 sm:w-44">
              <Switch
                checked={open}
                disabled={disabled}
                aria-label={t('ui.openOnDay', { day: dayName })}
                onCheckedChange={(on) => setDay(weekday, on ? [{ opens: '08:00', closes: '23:00' }] : [])}
              />
              <span className="font-semibold">{dayName}</span>
            </div>
            <div className="flex flex-1 flex-col gap-2">
              {!open ? (
                <p className="flex min-h-11 items-center text-sm text-muted-foreground">{t('hours.closed')}</p>
              ) : (
                ranges.map((range, index) => (
                  <div key={index} className="flex flex-wrap items-center gap-2">
                    <Input
                      type="time"
                      value={range.opens}
                      disabled={disabled}
                      aria-label={t('ui.opensAt', { day: dayName })}
                      className="ltr-nums w-32"
                      onChange={(e) =>
                        setDay(
                          weekday,
                          ranges.map((r, i) => (i === index ? { ...r, opens: e.target.value } : r)),
                        )
                      }
                    />
                    <span aria-hidden="true">–</span>
                    <Input
                      type="time"
                      value={range.closes}
                      disabled={disabled}
                      aria-label={t('ui.closesAt', { day: dayName })}
                      className="ltr-nums w-32"
                      onChange={(e) =>
                        setDay(
                          weekday,
                          ranges.map((r, i) => (i === index ? { ...r, closes: e.target.value } : r)),
                        )
                      }
                    />
                    {range.closesNextDay ? (
                      <Badge variant="secondary">
                        <Moon aria-hidden="true" />
                        {range.opens === range.closes ? t('hours.open24h') : t('hours.closesAfterMidnight')}
                      </Badge>
                    ) : null}
                    {ranges.length > 1 ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        disabled={disabled}
                        aria-label={t('ui.removeRange')}
                        onClick={() => setDay(weekday, ranges.filter((_, i) => i !== index))}
                      >
                        <X aria-hidden="true" />
                      </Button>
                    ) : null}
                  </div>
                ))
              )}
              {overlapping.has(weekday) ? (
                <p role="alert" className="text-xs font-medium text-destructive">
                  {t('hours.overlap')}
                </p>
              ) : null}
            </div>
            {open ? (
              <div className="flex flex-wrap gap-1 sm:justify-end">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={disabled || ranges.length >= 4}
                  onClick={() => setDay(weekday, [...ranges, { opens: '18:00', closes: '23:00' }])}
                >
                  <Plus aria-hidden="true" />
                  {t('hours.addRange')}
                </Button>
                <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => copyToAll(weekday)}>
                  <Copy aria-hidden="true" />
                  {t('hours.copyToAll')}
                </Button>
              </div>
            ) : null}
          </div>
        );
      })}
      <p className="p-3 text-xs text-muted-foreground">{t('ui.afterMidnightHint')}</p>
    </div>
  );
}
