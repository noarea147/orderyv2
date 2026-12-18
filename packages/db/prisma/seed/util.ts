/** Deterministic helpers for the seed (seeded PRNG, ids, images, dates). */
import {
  TIME_ZONE,
  addDaysToLocalDate,
  getZonedParts,
  localWeekday,
  toLocalDate,
  zonedTimeToUtc,
  type ImageVariants,
} from '@ordery/shared';

/** mulberry32 — small, fast, deterministic PRNG. */
export function createRng(seed: number) {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number): number => min + Math.floor(next() * (max - min + 1));
  const chance = (p: number): boolean => next() < p;
  const pick = <T>(list: readonly T[]): T => {
    const value = list[Math.floor(next() * list.length)];
    if (value === undefined) throw new Error('pick() on an empty list');
    return value;
  };
  const shuffle = <T>(list: readonly T[]): T[] => {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i -= 1) {
      const j = Math.floor(next() * (i + 1));
      const a = out[i] as T;
      out[i] = out[j] as T;
      out[j] = a;
    }
    return out;
  };
  const sample = <T>(list: readonly T[], count: number): T[] => shuffle(list).slice(0, count);
  const TOKEN_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const token = (length = 22): string => {
    let out = '';
    for (let i = 0; i < length; i += 1) out += TOKEN_ALPHABET[Math.floor(next() * 64)];
    return out;
  };
  return { next, int, chance, pick, shuffle, sample, token };
}
export type Rng = ReturnType<typeof createRng>;

export const pad2 = (n: number): string => String(n).padStart(2, '0');
export const pad3 = (n: number): string => String(n).padStart(3, '0');

export function must<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`Seed: missing ${what}`);
  return value;
}

/** Round to the nearest 100 millimes (prices on Tunisian menus end in 00). */
export const round100 = (millimes: number): number => Math.round(millimes / 100) * 100;

type Ratio = 'wide' | 'square' | 'banner';
const RATIO: Record<Ratio, [number, number]> = { wide: [3, 2], square: [1, 1], banner: [3, 1] };

/** Placeholder image (picsum, stable per seed) in the 3 sizes the uploader produces. */
export function image(seed: string, ratio: Ratio = 'wide'): ImageVariants {
  const [w, h] = RATIO[ratio];
  const url = (width: number): string =>
    `https://picsum.photos/seed/${encodeURIComponent(seed)}/${width}/${Math.round((width * h) / w)}`;
  return { thumb: url(200), card: url(600), full: url(1400) };
}

const MS_PER_DAY = 86_400_000;
const MS_PER_MINUTE = 60_000;

/** Date helpers anchored on the seed time, working in Africa/Tunis local time. */
export function createClock(now: Date) {
  const today = toLocalDate(now);
  /** Local date `offset` days from today. */
  const day = (offset: number): string => addDaysToLocalDate(today, offset);
  /** Instant of `HH:MM` local time, `offset` days from today. */
  const at = (offset: number, time: string): Date => {
    const [y, m, d] = day(offset).split('-').map(Number) as [number, number, number];
    const [hh, mm] = time.split(':').map(Number) as [number, number];
    return zonedTimeToUtc(y, m, d, hh, mm, TIME_ZONE);
  };
  /** Smallest day offset ≥ `from` that falls on `weekday` (0 = Sunday). */
  const weekdayOffset = (weekday: number, from: number): number => {
    for (let o = from; o < from + 7; o += 1) {
      if (localWeekday(at(o, '12:00')) === weekday) return o;
    }
    return from;
  };
  const daysAgo = (days: number): Date => new Date(now.getTime() - days * MS_PER_DAY);
  const minutesAgo = (minutes: number): Date => new Date(now.getTime() - minutes * MS_PER_MINUTE);
  const inDays = (days: number): Date => new Date(now.getTime() + days * MS_PER_DAY);
  /** DATE column value (UTC midnight) for a local date string. */
  const dateOnly = (localDate: string): Date => new Date(`${localDate}T00:00:00.000Z`);
  const year = getZonedParts(now).year;
  return { now, today, year, day, at, weekdayOffset, daysAgo, minutesAgo, inDays, dateOnly };
}
export type Clock = ReturnType<typeof createClock>;

export function chunk<T>(list: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}
