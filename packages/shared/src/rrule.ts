/**
 * Minimal RRULE support for recurring events (weekly football night, daily happy hour…).
 * Supported: FREQ=DAILY|WEEKLY|MONTHLY, INTERVAL, BYDAY (weekly), COUNT, UNTIL.
 * Occurrences keep the same wall-clock time in Africa/Tunis as the first one.
 */
import { getZonedParts, zonedTimeToUtc } from './time';

export type RRuleFreq = 'DAILY' | 'WEEKLY' | 'MONTHLY';
export const RRULE_DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;
export type RRuleDay = (typeof RRULE_DAYS)[number];

export interface ParsedRRule {
  freq: RRuleFreq;
  interval: number;
  /** Weekdays as 0 = Sunday … 6 = Saturday (WEEKLY only). */
  byDay: number[];
  count: number | null;
  until: Date | null;
}

const MS_PER_DAY = 86_400_000;

function parseUntil(value: string): Date | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(value);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (m[4] === undefined) return zonedTimeToUtc(y, mo, d, 23, 59);
  const [h, mi, s] = [Number(m[4]), Number(m[5]), Number(m[6])];
  if (m[7] === 'Z') return new Date(Date.UTC(y, mo - 1, d, h, mi, s));
  return zonedTimeToUtc(y, mo, d, h, mi);
}

/** Parses an RRULE string (with or without the `RRULE:` prefix). Returns null when invalid/unsupported. */
export function parseRRule(rule: string | null | undefined): ParsedRRule | null {
  if (!rule) return null;
  const body = rule.trim().replace(/^RRULE:/i, '');
  if (!body) return null;
  const parts = new Map<string, string>();
  for (const chunk of body.split(';')) {
    if (!chunk) continue;
    const eq = chunk.indexOf('=');
    if (eq <= 0) return null;
    parts.set(chunk.slice(0, eq).toUpperCase(), chunk.slice(eq + 1).toUpperCase());
  }
  const freq = parts.get('FREQ');
  if (freq !== 'DAILY' && freq !== 'WEEKLY' && freq !== 'MONTHLY') return null;
  let interval = 1;
  if (parts.has('INTERVAL')) {
    interval = Number.parseInt(parts.get('INTERVAL') ?? '', 10);
    if (!Number.isInteger(interval) || interval < 1 || interval > 366) return null;
  }
  const byDay: number[] = [];
  const byDayRaw = parts.get('BYDAY');
  if (byDayRaw) {
    for (const d of byDayRaw.split(',')) {
      const idx = (RRULE_DAYS as readonly string[]).indexOf(d);
      if (idx < 0) return null;
      if (!byDay.includes(idx)) byDay.push(idx);
    }
    byDay.sort((a, b) => a - b);
  }
  let count: number | null = null;
  if (parts.has('COUNT')) {
    count = Number.parseInt(parts.get('COUNT') ?? '', 10);
    if (!Number.isInteger(count) || count < 1) return null;
  }
  let until: Date | null = null;
  if (parts.has('UNTIL')) {
    until = parseUntil(parts.get('UNTIL') ?? '');
    if (!until) return null;
  }
  for (const key of parts.keys()) {
    if (!['FREQ', 'INTERVAL', 'BYDAY', 'COUNT', 'UNTIL', 'WKST'].includes(key)) return null;
  }
  return { freq, interval, byDay, count, until };
}

export function isValidRRule(rule: string | null | undefined): boolean {
  return parseRRule(rule) !== null;
}

export interface BuildRRuleInput {
  freq: RRuleFreq;
  interval?: number;
  /** 0 = Sunday … 6 = Saturday */
  byDay?: readonly number[];
  count?: number | null;
  /** Local date `YYYY-MM-DD` (inclusive). */
  until?: string | null;
}

/** Builds an RRULE string: `buildRRule({ freq: 'WEEKLY', byDay: [3] })` → `"FREQ=WEEKLY;BYDAY=WE"`. */
export function buildRRule(input: BuildRRuleInput): string {
  const parts = [`FREQ=${input.freq}`];
  if (input.interval && input.interval > 1) parts.push(`INTERVAL=${input.interval}`);
  if (input.freq === 'WEEKLY' && input.byDay && input.byDay.length > 0) {
    const days = [...new Set(input.byDay)]
      .sort((a, b) => a - b)
      .map((d) => RRULE_DAYS[d])
      .filter((d): d is RRuleDay => d !== undefined);
    if (days.length > 0) parts.push(`BYDAY=${days.join(',')}`);
  }
  if (input.count) parts.push(`COUNT=${input.count}`);
  if (input.until) parts.push(`UNTIL=${input.until.replace(/-/g, '')}`);
  return parts.join(';');
}

export interface Occurrence {
  startsAt: Date;
  endsAt: Date;
}

export interface RecurringEventInput {
  startsAt: Date;
  endsAt: Date;
  rrule?: string | null;
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Occurrences of an event overlapping `[windowStart, windowEnd)`, sorted by start.
 * A non-recurring event (or an invalid rule) yields its single occurrence when it overlaps.
 * `max` caps the number of returned occurrences (default 100).
 */
export function expandOccurrences(
  event: RecurringEventInput,
  windowStart: Date,
  windowEnd: Date,
  max = 100,
): Occurrence[] {
  const durationMs = Math.max(0, event.endsAt.getTime() - event.startsAt.getTime());
  const overlaps = (start: Date): boolean =>
    start.getTime() < windowEnd.getTime() && start.getTime() + durationMs > windowStart.getTime();
  const rule = parseRRule(event.rrule);
  if (!rule) {
    return overlaps(event.startsAt) ? [{ startsAt: event.startsAt, endsAt: event.endsAt }] : [];
  }

  const first = getZonedParts(event.startsAt);
  const firstDay = Math.floor(Date.UTC(first.year, first.month - 1, first.day) / MS_PER_DAY);
  const out: Occurrence[] = [];
  let produced = 0;
  const hardStop = Math.min(
    windowEnd.getTime(),
    rule.until ? rule.until.getTime() : Number.POSITIVE_INFINITY,
  );

  /** Returns false to stop the iteration. */
  const emit = (year: number, month: number, day: number): boolean => {
    const start = zonedTimeToUtc(year, month, day, first.hour, first.minute);
    if (start.getTime() < event.startsAt.getTime()) return true;
    if (rule.until && start.getTime() > rule.until.getTime()) return false;
    if (rule.count !== null && produced >= rule.count) return false;
    produced += 1;
    if (start.getTime() >= windowEnd.getTime()) return false;
    if (overlaps(start)) {
      out.push({ startsAt: start, endsAt: new Date(start.getTime() + durationMs) });
      if (out.length >= max) return false;
    }
    return true;
  };

  if (rule.freq === 'MONTHLY') {
    // Safety bound: 50 years of months.
    for (let i = 0; i < 600; i += rule.interval) {
      const monthIndex = first.month - 1 + i;
      const year = first.year + Math.floor(monthIndex / 12);
      const month = (monthIndex % 12) + 1;
      if (first.day > daysInMonth(year, month)) continue; // e.g. the 31st in a 30-day month
      if (zonedTimeToUtc(year, month, 1).getTime() > hardStop) break;
      if (!emit(year, month, first.day)) break;
    }
    return out;
  }

  const byDay =
    rule.freq === 'WEEKLY' ? (rule.byDay.length > 0 ? rule.byDay : [first.weekday]) : null;
  // Weeks start on Monday for INTERVAL counting.
  const firstWeekStart = firstDay - ((first.weekday + 6) % 7);
  // Skip ahead when there is no COUNT (COUNT needs every occurrence from the first one).
  let day = firstDay;
  if (rule.count === null) {
    const windowDay = Math.floor((windowStart.getTime() - durationMs) / MS_PER_DAY) - 1;
    if (windowDay > firstDay) day = windowDay;
  }
  // Safety bound: 20 years of days.
  const lastDay = Math.min(firstDay + 7305, Math.floor(hardStop / MS_PER_DAY) + 1);
  for (; day <= lastDay; day++) {
    if (byDay) {
      const weekday = new Date(day * MS_PER_DAY).getUTCDay();
      if (!byDay.includes(weekday)) continue;
      const weekIndex = Math.floor((day - firstWeekStart) / 7);
      if (weekIndex % rule.interval !== 0) continue;
    } else if ((day - firstDay) % rule.interval !== 0) {
      continue;
    }
    const d = new Date(day * MS_PER_DAY);
    if (!emit(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())) break;
  }
  return out;
}

/** Next occurrence starting at or after `after` (default now), looking up to `horizonDays` ahead. */
export function nextOccurrence(
  event: RecurringEventInput,
  after: Date = new Date(),
  horizonDays = 370,
): Occurrence | null {
  const list = expandOccurrences(
    event,
    after,
    new Date(after.getTime() + horizonDays * MS_PER_DAY),
    5,
  );
  return list.find((o) => o.startsAt.getTime() >= after.getTime()) ?? list[0] ?? null;
}

/**
 * Is the event entirely in the past (so it can be archived)? Recurring events are past only when
 * their rule has ended (UNTIL/COUNT) and the last occurrence is over.
 */
export function isEventPast(event: RecurringEventInput, now: Date = new Date()): boolean {
  const rule = parseRRule(event.rrule);
  if (!rule) return event.endsAt.getTime() < now.getTime();
  if (rule.count === null && rule.until === null) return false;
  return nextOccurrence(event, now) === null && event.startsAt.getTime() < now.getTime();
}
