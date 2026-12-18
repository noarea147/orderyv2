/** Opening hours, special days, Ramadan schedules and the dashboard calendar feed. */
import {
  prisma,
  type OpeningHours,
  type RamadanPeriod,
  type RamadanSchedule,
  type SpecialHours,
} from '@ordery/db';
import { expandOccurrences, localDayBounds, timeToMinutes, type LocalDate } from '@ordery/shared';

/** `YYYY-MM-DD` → the UTC midnight `Date` Prisma stores in a DATE column. */
export function dateColumn(date: LocalDate): Date {
  return new Date(`${date}T00:00:00.000Z`);
}

/** DATE column → `YYYY-MM-DD`. */
export function localDateOf(value: Date): string {
  return value.toISOString().slice(0, 10);
}

/** A range ends after midnight when it closes at or before it opens (`18:00–02:00`). */
export function closesNextDay(opens: string, closes: string): boolean {
  return timeToMinutes(closes) <= timeToMinutes(opens);
}

export function toRangeDto(r: OpeningHours) {
  return {
    id: r.id,
    weekday: r.weekday,
    opens: r.opens,
    closes: r.closes,
    closesNextDay: r.closesNextDay,
  };
}

export function toSpecialDto(s: SpecialHours) {
  return {
    id: s.id,
    date: localDateOf(s.date),
    closed: s.closed,
    opens: s.opens,
    closes: s.closes,
    closesNextDay: s.closesNextDay,
    note: s.note,
  };
}

export function toRamadanDto(r: RamadanSchedule, period: RamadanPeriod | undefined) {
  return {
    id: r.id,
    year: r.year,
    opens: r.opens,
    closes: r.closes,
    closesNextDay: r.closesNextDay,
    note: r.note,
    period: period
      ? {
          start: localDateOf(period.startsOn),
          end: localDateOf(period.endsOn),
          approximate: period.approximate,
        }
      : null,
  };
}

export function toPeriodDto(p: RamadanPeriod) {
  return {
    year: p.year,
    start: localDateOf(p.startsOn),
    end: localDateOf(p.endsOn),
    approximate: p.approximate,
  };
}

/** Everything the hours page shows. */
export async function loadHours(venueId: string, today: LocalDate) {
  const [weekly, special, ramadan, periods] = await Promise.all([
    prisma.openingHours.findMany({
      where: { venueId },
      orderBy: [{ weekday: 'asc' }, { opens: 'asc' }],
    }),
    prisma.specialHours.findMany({
      where: { venueId, date: { gte: dateColumn(today) } },
      orderBy: { date: 'asc' },
      take: 200,
    }),
    prisma.ramadanSchedule.findMany({ where: { venueId }, orderBy: { year: 'asc' } }),
    prisma.ramadanPeriod.findMany({ orderBy: { year: 'asc' } }),
  ]);
  const byYear = new Map(periods.map((p) => [p.year, p]));
  return {
    weekly: weekly.map(toRangeDto),
    special: special.map(toSpecialDto),
    ramadan: ramadan.map((r) => toRamadanDto(r, byYear.get(r.year))),
    ramadanPeriods: periods.map(toPeriodDto),
  };
}

/**
 * Calendar feed (month / week view): special days, Ramadan days and event occurrences between two
 * local dates (inclusive). Recurring events are expanded with their RRULE.
 */
export async function calendarFeed(venueId: string, from: LocalDate, to: LocalDate) {
  const start = localDayBounds(from).start;
  const end = localDayBounds(to).end;
  const [special, events, periods, ramadan] = await Promise.all([
    prisma.specialHours.findMany({
      where: { venueId, date: { gte: dateColumn(from), lte: dateColumn(to) } },
      orderBy: { date: 'asc' },
    }),
    prisma.event.findMany({
      where: {
        venueId,
        status: { in: ['draft', 'published', 'cancelled'] },
        startsAt: { lt: end },
        OR: [{ rrule: { not: null } }, { endsAt: { gt: start } }],
      },
      orderBy: { startsAt: 'asc' },
    }),
    prisma.ramadanPeriod.findMany({
      where: { startsOn: { lte: dateColumn(to) }, endsOn: { gte: dateColumn(from) } },
    }),
    prisma.ramadanSchedule.findMany({ where: { venueId } }),
  ]);
  const schedules = new Map(ramadan.map((r) => [r.year, r]));
  const occurrences = events.flatMap((e) =>
    expandOccurrences(
      { startsAt: e.startsAt, endsAt: e.endsAt, rrule: e.rrule },
      start,
      end,
      200,
    ).map((o) => ({
      eventId: e.id,
      title: e.title,
      category: e.category,
      status: e.status,
      recurring: Boolean(e.rrule),
      startsAt: o.startsAt,
      endsAt: o.endsAt,
    })),
  );
  occurrences.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  return {
    from,
    to,
    specialHours: special.map(toSpecialDto),
    ramadan: periods.map((p) => {
      const schedule = schedules.get(p.year);
      return {
        ...toPeriodDto(p),
        hours: schedule
          ? { opens: schedule.opens, closes: schedule.closes, note: schedule.note }
          : null,
      };
    }),
    events: occurrences,
  };
}
