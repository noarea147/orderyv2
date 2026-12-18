/**
 * Opening-hours data for many venues in three queries, and the open status computed with the
 * shared engine (Africa/Tunis, past-midnight ranges, special days, Ramadan).
 */
import { prisma } from '@ordery/db';
import {
  addDaysToLocalDate,
  getOpenStatus,
  toLocalDate,
  type LocalDate,
  type OpenStatus,
  type RamadanHours,
  type SpecialDay,
  type WeeklyRange,
} from '@ordery/shared';

export interface RamadanPeriodLite {
  year: number;
  start: LocalDate;
  end: LocalDate;
  approximate: boolean;
}

const PERIOD_TTL_MS = 60_000;
let periodCache: { at: number; periods: RamadanPeriodLite[] } | null = null;

function isoDate(d: Date): LocalDate {
  return d.toISOString().slice(0, 10) as LocalDate;
}

/** Admin-managed Ramadan dates (cached for a minute). */
export async function ramadanPeriods(): Promise<RamadanPeriodLite[]> {
  if (periodCache && Date.now() - periodCache.at < PERIOD_TTL_MS) return periodCache.periods;
  const rows = await prisma.ramadanPeriod.findMany({ orderBy: { year: 'asc' } });
  const periods = rows.map((r) => ({
    year: r.year,
    start: isoDate(r.startsOn),
    end: isoDate(r.endsOn),
    approximate: r.approximate,
  }));
  periodCache = { at: Date.now(), periods };
  return periods;
}

/** Test hook: forget cached Ramadan periods. */
export function clearRamadanCache(): void {
  periodCache = null;
}

/** The Ramadan period that is current or starts within the next 8 days (the engine's look-ahead). */
export function relevantRamadanPeriod(
  periods: RamadanPeriodLite[],
  now: Date,
): RamadanPeriodLite | null {
  const today = toLocalDate(now);
  const horizon = addDaysToLocalDate(today, 8);
  const yesterday = addDaysToLocalDate(today, -1);
  return periods.find((p) => p.end >= yesterday && p.start <= horizon) ?? null;
}

export interface HoursBundle {
  now: Date;
  weekly: Map<string, WeeklyRange[]>;
  special: Map<string, SpecialDay[]>;
  ramadan: Map<string, RamadanHours>;
  period: RamadanPeriodLite | null;
}

export async function loadHours(venueIds: string[], now: Date): Promise<HoursBundle> {
  const periods = await ramadanPeriods();
  const period = relevantRamadanPeriod(periods, now);
  const bundle: HoursBundle = {
    now,
    weekly: new Map(),
    special: new Map(),
    ramadan: new Map(),
    period,
  };
  if (venueIds.length === 0) return bundle;
  const today = toLocalDate(now);
  const from = new Date(`${addDaysToLocalDate(today, -1)}T00:00:00.000Z`);
  const to = new Date(`${addDaysToLocalDate(today, 9)}T00:00:00.000Z`);
  const [weekly, special, ramadan] = await Promise.all([
    prisma.openingHours.findMany({
      where: { venueId: { in: venueIds } },
      select: { venueId: true, weekday: true, opens: true, closes: true, closesNextDay: true },
    }),
    prisma.specialHours.findMany({
      where: { venueId: { in: venueIds }, date: { gte: from, lte: to } },
      select: {
        venueId: true,
        date: true,
        closed: true,
        opens: true,
        closes: true,
        closesNextDay: true,
        note: true,
      },
    }),
    period
      ? prisma.ramadanSchedule.findMany({
          where: { venueId: { in: venueIds }, year: period.year },
          select: { venueId: true, opens: true, closes: true, closesNextDay: true, note: true },
        })
      : Promise.resolve([]),
  ]);
  for (const row of weekly) {
    const list = bundle.weekly.get(row.venueId) ?? [];
    list.push({
      weekday: row.weekday,
      opens: row.opens,
      closes: row.closes,
      closesNextDay: row.closesNextDay,
    });
    bundle.weekly.set(row.venueId, list);
  }
  for (const row of special) {
    const list = bundle.special.get(row.venueId) ?? [];
    list.push({
      date: row.date,
      closed: row.closed,
      opens: row.opens,
      closes: row.closes,
      closesNextDay: row.closesNextDay,
      note: row.note,
    });
    bundle.special.set(row.venueId, list);
  }
  for (const row of ramadan) {
    bundle.ramadan.set(row.venueId, {
      opens: row.opens,
      closes: row.closes,
      closesNextDay: row.closesNextDay,
      note: row.note,
    });
  }
  return bundle;
}

export function openStatusOf(venueId: string, bundle: HoursBundle): OpenStatus {
  return getOpenStatus({
    weekly: bundle.weekly.get(venueId) ?? [],
    special: bundle.special.get(venueId) ?? [],
    ramadan: bundle.ramadan.get(venueId) ?? null,
    ramadanPeriod: bundle.period ? { start: bundle.period.start, end: bundle.period.end } : null,
    now: bundle.now,
  });
}
