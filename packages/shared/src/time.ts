/**
 * Opening-hours engine. All wall-clock logic runs in Africa/Tunis; timestamps are UTC `Date`s.
 * Uses `Intl` only (no date library), so it runs unchanged in Node, browsers and React Native (Hermes).
 */
import { TIME_ZONE, type RamadanPeriod } from './constants/domain';

/** `HH:MM`, 24 h. */
export type TimeHM = string;
/** Local calendar date `YYYY-MM-DD` (Africa/Tunis). */
export type LocalDate = string;

export interface TimeRange {
  opens: TimeHM;
  closes: TimeHM;
  /** The range ends after midnight. Also inferred when `closes <= opens`. */
  closesNextDay?: boolean | null;
}

export interface WeeklyRange extends TimeRange {
  /** 0 = Sunday … 6 = Saturday (same as `Date#getDay`). */
  weekday: number;
}

export interface SpecialDay {
  date: LocalDate | Date;
  closed: boolean;
  opens?: TimeHM | null;
  closes?: TimeHM | null;
  closesNextDay?: boolean | null;
  note?: string | null;
}

export interface RamadanHours extends TimeRange {
  note?: string | null;
}

export interface OpeningHoursInput {
  weekly: readonly WeeklyRange[];
  special?: readonly SpecialDay[];
  /** Venue's Ramadan schedule (optional). Only applied inside `ramadanPeriod`. */
  ramadan?: RamadanHours | null;
  /** Ramadan dates for the relevant year (inclusive local dates). */
  ramadanPeriod?: Pick<RamadanPeriod, 'start' | 'end'> | null;
  now?: Date;
}

export type OpenReason =
  /** Open under the regular weekly hours. */
  | 'regular'
  /** Open under special hours for that date. */
  | 'special_hours'
  /** Open under the Ramadan schedule. */
  | 'ramadan'
  /** Closed right now (outside every range). */
  | 'closed'
  /** Closed because today is marked as an exceptional closure. */
  | 'special_closed'
  /** The venue has not configured any hours. */
  | 'no_hours';

export interface OpenStatus {
  isOpen: boolean;
  /** When the current open period ends (null when closed). */
  closesAt: Date | null;
  /** When the next open period starts (null when open, or when nothing opens within 8 days). */
  opensAt: Date | null;
  reason: OpenReason;
  /** Note of the special day / Ramadan schedule in effect, if any. */
  note?: string | null;
}

export interface ZonedParts {
  year: number;
  /** 1–12 */
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  /** 0 = Sunday … 6 = Saturday */
  weekday: number;
}

const MS_PER_MINUTE = 60_000;
const MINUTES_PER_DAY = 1440;
const MS_PER_DAY = 86_400_000;
/** Africa/Tunis has been UTC+1 without DST since 2009; used only if `Intl` time zones are unavailable. */
const FALLBACK_OFFSET_MINUTES = 60;

const formatterCache = new Map<string, Intl.DateTimeFormat | null>();

function getFormatter(timeZone: string): Intl.DateTimeFormat | null {
  if (formatterCache.has(timeZone)) return formatterCache.get(timeZone) ?? null;
  let fmt: Intl.DateTimeFormat | null = null;
  try {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    // Probe once: some runtimes construct fine but throw on format.
    fmt.formatToParts(new Date(0));
  } catch {
    fmt = null;
  }
  formatterCache.set(timeZone, fmt);
  return fmt;
}

/** Wall-clock parts of an instant in a time zone (default Africa/Tunis). */
export function getZonedParts(date: Date, timeZone: string = TIME_ZONE): ZonedParts {
  const fmt = getFormatter(timeZone);
  if (!fmt) {
    const shifted = new Date(date.getTime() + FALLBACK_OFFSET_MINUTES * MS_PER_MINUTE);
    return {
      year: shifted.getUTCFullYear(),
      month: shifted.getUTCMonth() + 1,
      day: shifted.getUTCDate(),
      hour: shifted.getUTCHours(),
      minute: shifted.getUTCMinutes(),
      second: shifted.getUTCSeconds(),
      weekday: shifted.getUTCDay(),
    };
  }
  const out: Record<string, number> = {};
  for (const part of fmt.formatToParts(date)) {
    if (part.type !== 'literal') out[part.type] = Number.parseInt(part.value, 10);
  }
  const year = out.year ?? 1970;
  const month = out.month ?? 1;
  const day = out.day ?? 1;
  const hour = (out.hour ?? 0) % 24;
  return {
    year,
    month,
    day,
    hour,
    minute: out.minute ?? 0,
    second: out.second ?? 0,
    weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay(),
  };
}

/** Converts a wall-clock time in a zone to the UTC instant. */
export function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  timeZone: string = TIME_ZONE,
): Date {
  const target = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  let guess = target - FALLBACK_OFFSET_MINUTES * MS_PER_MINUTE;
  for (let i = 0; i < 3; i++) {
    const p = getZonedParts(new Date(guess), timeZone);
    const seen = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, 0, 0);
    const diff = target - seen;
    if (diff === 0) break;
    guess += diff;
  }
  return new Date(guess);
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** Local calendar date (`YYYY-MM-DD`) of an instant in Africa/Tunis. */
export function toLocalDate(date: Date, timeZone: string = TIME_ZONE): LocalDate {
  const p = getZonedParts(date, timeZone);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

/** Weekday (0 = Sunday) of an instant in Africa/Tunis. */
export function localWeekday(date: Date, timeZone: string = TIME_ZONE): number {
  return getZonedParts(date, timeZone).weekday;
}

/** `HH:MM` of an instant in Africa/Tunis. */
export function formatTimeHM(date: Date, timeZone: string = TIME_ZONE): TimeHM {
  const p = getZonedParts(date, timeZone);
  return `${pad2(p.hour)}:${pad2(p.minute)}`;
}

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isTimeHM(value: unknown): value is TimeHM {
  return typeof value === 'string' && TIME_RE.test(value);
}

export function isLocalDate(value: unknown): value is LocalDate {
  if (typeof value !== 'string') return false;
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

/** Minutes since midnight. Throws on a malformed time. */
export function timeToMinutes(time: TimeHM): number {
  const m = TIME_RE.exec(time);
  if (!m) throw new RangeError(`Invalid time "${time}", expected HH:MM`);
  return Number(m[1]) * 60 + Number(m[2]);
}

export function minutesToTime(minutes: number): TimeHM {
  const m = ((minutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  return `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;
}

/** Day number (days since 1970-01-01) of a local date. */
function dayIndexOf(year: number, month: number, day: number): number {
  return Math.floor(Date.UTC(year, month - 1, day) / MS_PER_DAY);
}

function dayIndexOfLocalDate(date: LocalDate): number {
  const m = DATE_RE.exec(date);
  if (!m) throw new RangeError(`Invalid date "${date}", expected YYYY-MM-DD`);
  return dayIndexOf(Number(m[1]), Number(m[2]), Number(m[3]));
}

function localDateOfDayIndex(index: number): LocalDate {
  const d = new Date(index * MS_PER_DAY);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

function weekdayOfDayIndex(index: number): number {
  return new Date(index * MS_PER_DAY).getUTCDay();
}

function normalizeSpecialDate(date: LocalDate | Date): LocalDate {
  if (typeof date === 'string') return date.slice(0, 10);
  // `SpecialHours.date` is stored as a DATE (UTC midnight): read it in UTC to avoid shifting the day.
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

/** Add `days` to a local date. */
export function addDaysToLocalDate(date: LocalDate, days: number): LocalDate {
  return localDateOfDayIndex(dayIndexOfLocalDate(date) + days);
}

/** True when `date` (local) lies inside the inclusive period. */
export function isWithinPeriod(
  date: LocalDate,
  period: Pick<RamadanPeriod, 'start' | 'end'> | null | undefined,
): boolean {
  if (!period) return false;
  return date >= period.start && date <= period.end;
}

/** Picks the Ramadan period that contains `date`, if any. */
export function findRamadanPeriod<T extends Pick<RamadanPeriod, 'start' | 'end'>>(
  periods: readonly T[],
  date: Date | LocalDate,
): T | null {
  const local = typeof date === 'string' ? date : toLocalDate(date);
  return periods.find((p) => isWithinPeriod(local, p)) ?? null;
}

type RangeSource = 'regular' | 'special_hours' | 'ramadan';

interface DayResolution {
  ranges: TimeRange[];
  source: RangeSource | 'special_closed';
  note: string | null;
}

/**
 * Hours in effect for one local date. Precedence: special day (closure or special hours) →
 * Ramadan schedule (inside the Ramadan period) → weekly hours.
 */
export function resolveDayRanges(
  input: Omit<OpeningHoursInput, 'now'>,
  date: LocalDate,
): DayResolution {
  const special = input.special?.find((s) => normalizeSpecialDate(s.date) === date);
  if (special) {
    if (special.closed) return { ranges: [], source: 'special_closed', note: special.note ?? null };
    if (special.opens && special.closes) {
      return {
        ranges: [
          { opens: special.opens, closes: special.closes, closesNextDay: special.closesNextDay },
        ],
        source: 'special_hours',
        note: special.note ?? null,
      };
    }
    // A special day that is neither closed nor has hours is just a note: fall through.
  }
  if (input.ramadan && isWithinPeriod(date, input.ramadanPeriod)) {
    return {
      ranges: [input.ramadan],
      source: 'ramadan',
      note: input.ramadan.note ?? null,
    };
  }
  const weekday = weekdayOfDayIndex(dayIndexOfLocalDate(date));
  return {
    ranges: input.weekly.filter((r) => r.weekday === weekday),
    source: 'regular',
    note: special?.note ?? null,
  };
}

interface AbsInterval {
  /** Local minutes since epoch (dayIndex * 1440 + minutes). */
  start: number;
  end: number;
  source: RangeSource;
  note: string | null;
}

function rangeToInterval(
  dayIndex: number,
  range: TimeRange,
  source: RangeSource,
  note: string | null,
): AbsInterval | null {
  if (!isTimeHM(range.opens) || !isTimeHM(range.closes)) return null;
  const opens = timeToMinutes(range.opens);
  const closes = timeToMinutes(range.closes);
  const overnight = range.closesNextDay === true || closes <= opens;
  const start = dayIndex * MINUTES_PER_DAY + opens;
  const end = dayIndex * MINUTES_PER_DAY + closes + (overnight ? MINUTES_PER_DAY : 0);
  if (end <= start) return null;
  return { start, end, source, note };
}

function buildIntervals(
  input: Omit<OpeningHoursInput, 'now'>,
  fromDayIndex: number,
  toDayIndex: number,
): AbsInterval[] {
  const intervals: AbsInterval[] = [];
  for (let d = fromDayIndex; d <= toDayIndex; d++) {
    const res = resolveDayRanges(input, localDateOfDayIndex(d));
    if (res.source === 'special_closed') continue;
    for (const range of res.ranges) {
      const interval = rangeToInterval(d, range, res.source, res.note);
      if (interval) intervals.push(interval);
    }
  }
  intervals.sort((a, b) => a.start - b.start || a.end - b.end);
  // Merge overlapping / touching intervals so "closes at" reflects the real closing time.
  const merged: AbsInterval[] = [];
  for (const cur of intervals) {
    const last = merged[merged.length - 1];
    if (last && cur.start <= last.end) {
      if (cur.end > last.end) last.end = cur.end;
    } else {
      merged.push({ ...cur });
    }
  }
  return merged;
}

function absMinutesToDate(abs: number): Date {
  const dayIndex = Math.floor(abs / MINUTES_PER_DAY);
  const minutes = abs - dayIndex * MINUTES_PER_DAY;
  const d = new Date(dayIndex * MS_PER_DAY);
  return zonedTimeToUtc(
    d.getUTCFullYear(),
    d.getUTCMonth() + 1,
    d.getUTCDate(),
    Math.floor(minutes / 60),
    minutes % 60,
  );
}

/** Number of days scanned ahead when looking for the next opening. */
const LOOKAHEAD_DAYS = 8;

/**
 * Open/closed status at `now` (default: current time).
 * Handles several ranges per day, ranges past midnight (still open at 00:30 from yesterday's range),
 * exceptional closures, special hours and the Ramadan schedule.
 */
export function getOpenStatus(input: OpeningHoursInput): OpenStatus {
  const now = input.now ?? new Date();
  const hasAnyHours =
    input.weekly.length > 0 ||
    Boolean(input.ramadan) ||
    Boolean(input.special?.some((s) => !s.closed && s.opens && s.closes));
  const p = getZonedParts(now);
  const today = dayIndexOf(p.year, p.month, p.day);
  const nowAbs = today * MINUTES_PER_DAY + p.hour * 60 + p.minute;
  const todayRes = resolveDayRanges(input, localDateOfDayIndex(today));

  if (!hasAnyHours) {
    return {
      isOpen: false,
      closesAt: null,
      opensAt: null,
      reason: 'no_hours',
      note: todayRes.note,
    };
  }

  const intervals = buildIntervals(input, today - 1, today + LOOKAHEAD_DAYS);
  const current = intervals.find((i) => i.start <= nowAbs && nowAbs < i.end);
  if (current) {
    return {
      isOpen: true,
      closesAt: absMinutesToDate(current.end),
      opensAt: null,
      reason: current.source,
      note: current.note,
    };
  }
  const next = intervals.find((i) => i.start > nowAbs);
  return {
    isOpen: false,
    closesAt: null,
    opensAt: next ? absMinutesToDate(next.start) : null,
    reason: todayRes.source === 'special_closed' ? 'special_closed' : 'closed',
    note: todayRes.note,
  };
}

/** Convenience wrapper around {@link getOpenStatus}. */
export function isOpenNow(input: OpeningHoursInput): boolean {
  return getOpenStatus(input).isOpen;
}

/** Next time the venue opens (null when it is open now or nothing is scheduled in the next 8 days). */
export function nextOpening(input: OpeningHoursInput): Date | null {
  return getOpenStatus(input).opensAt;
}

export interface OpenStatusLabel {
  /** i18n key under `venue.status.*` in `@ordery/shared/i18n`. */
  key:
    | 'venue.status.openUntil'
    | 'venue.status.open'
    | 'venue.status.closedOpensAt'
    | 'venue.status.closedOpensTomorrowAt'
    | 'venue.status.closedOpensDayAt'
    | 'venue.status.closed'
    | 'venue.status.closedToday'
    | 'venue.status.noHours';
  params: { time?: TimeHM; weekday?: number };
}

/**
 * Turns an {@link OpenStatus} into an i18n key + params ("Open · closes 01:00", "Closed · opens 08:00").
 * `weekday` (0–6) is provided when the next opening is neither today nor tomorrow.
 */
export function describeOpenStatus(status: OpenStatus, now: Date = new Date()): OpenStatusLabel {
  if (status.reason === 'no_hours') return { key: 'venue.status.noHours', params: {} };
  if (status.isOpen) {
    return status.closesAt
      ? { key: 'venue.status.openUntil', params: { time: formatTimeHM(status.closesAt) } }
      : { key: 'venue.status.open', params: {} };
  }
  if (!status.opensAt) {
    return {
      key: status.reason === 'special_closed' ? 'venue.status.closedToday' : 'venue.status.closed',
      params: {},
    };
  }
  const time = formatTimeHM(status.opensAt);
  const dayDiff =
    dayIndexOfLocalDate(toLocalDate(status.opensAt)) - dayIndexOfLocalDate(toLocalDate(now));
  if (dayDiff <= 0) return { key: 'venue.status.closedOpensAt', params: { time } };
  if (dayDiff === 1) return { key: 'venue.status.closedOpensTomorrowAt', params: { time } };
  return {
    key: 'venue.status.closedOpensDayAt',
    params: { time, weekday: localWeekday(status.opensAt) },
  };
}

/** `"08:00 – 01:00"` for display. */
export function formatRange(range: TimeRange): string {
  return `${range.opens} – ${range.closes}`;
}

export interface DaySchedule {
  weekday: number;
  ranges: TimeRange[];
}

/** Weekly hours grouped by weekday, Monday first, ranges sorted by opening time. */
export function groupWeeklyHours(
  weekly: readonly WeeklyRange[],
  weekStartsOn: 0 | 1 | 6 = 1,
): DaySchedule[] {
  const days: DaySchedule[] = [];
  for (let i = 0; i < 7; i++) {
    const weekday = (weekStartsOn + i) % 7;
    const ranges = weekly
      .filter((r) => r.weekday === weekday)
      .map((r) => ({ opens: r.opens, closes: r.closes, closesNextDay: r.closesNextDay }))
      .sort((a, b) => a.opens.localeCompare(b.opens));
    days.push({ weekday, ranges });
  }
  return days;
}

/** Validates that the ranges of each day do not overlap. Returns the weekdays with a conflict. */
export function findOverlappingDays(weekly: readonly WeeklyRange[]): number[] {
  const conflicts = new Set<number>();
  for (let weekday = 0; weekday < 7; weekday++) {
    const intervals = weekly
      .filter((r) => r.weekday === weekday)
      .map((r) => rangeToInterval(0, r, 'regular', null))
      .filter((i): i is AbsInterval => i !== null)
      .sort((a, b) => a.start - b.start);
    for (let i = 1; i < intervals.length; i++) {
      const prev = intervals[i - 1];
      const cur = intervals[i];
      if (prev && cur && cur.start < prev.end) conflicts.add(weekday);
    }
  }
  return [...conflicts];
}

/**
 * Is a menu with a daily time window (e.g. Breakfast 07:00–11:00) active at `now`?
 * A menu without a window is always active. Windows may cross midnight.
 */
export function isMenuActive(
  activeFrom: TimeHM | null | undefined,
  activeTo: TimeHM | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!activeFrom || !activeTo) return true;
  const p = getZonedParts(now);
  const cur = p.hour * 60 + p.minute;
  const from = timeToMinutes(activeFrom);
  const to = timeToMinutes(activeTo);
  if (from === to) return true;
  return from < to ? cur >= from && cur < to : cur >= from || cur < to;
}

/** Start (inclusive) and end (exclusive) instants of a local day. */
export function localDayBounds(date: LocalDate): { start: Date; end: Date } {
  const idx = dayIndexOfLocalDate(date);
  return {
    start: absMinutesToDate(idx * MINUTES_PER_DAY),
    end: absMinutesToDate((idx + 1) * MINUTES_PER_DAY),
  };
}

/** Monday 00:00 → next Monday 00:00 (Africa/Tunis) of the week containing `now` — "events this week". */
export function localWeekBounds(now: Date = new Date()): { start: Date; end: Date } {
  const p = getZonedParts(now);
  const today = dayIndexOf(p.year, p.month, p.day);
  const sinceMonday = (p.weekday + 6) % 7;
  const monday = today - sinceMonday;
  return {
    start: absMinutesToDate(monday * MINUTES_PER_DAY),
    end: absMinutesToDate((monday + 7) * MINUTES_PER_DAY),
  };
}

/** Whole days between two instants, by local calendar date (b − a). */
export function localDaysBetween(a: Date, b: Date): number {
  return dayIndexOfLocalDate(toLocalDate(b)) - dayIndexOfLocalDate(toLocalDate(a));
}
