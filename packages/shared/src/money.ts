/**
 * Money helpers. TND has 3 decimals (millimes). All amounts are INTEGER millimes: 4500 = 4,500 DT.
 * No floating point is ever used on money values: parsing goes through digit strings, arithmetic is integer.
 */

export type Millimes = number;

export const MILLIMES_PER_DINAR = 1000;
/** Upper bound accepted for a single amount (9 999 999,999 DT) — far below Number.MAX_SAFE_INTEGER. */
export const MAX_MILLIMES = 9_999_999_999;

export type MoneyLocale = 'fr' | 'ar' | 'en';

export interface FormatTNDOptions {
  /** Append the currency symbol (`DT` / `د.ت`). Default true. */
  symbol?: boolean;
  /** Drop the millimes when they are zero (`12 DT`). Default false. */
  trimZeros?: boolean;
}

export function isMillimes(value: unknown): value is Millimes {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

export function assertMillimes(value: unknown, label = 'amount'): asserts value is Millimes {
  if (!isMillimes(value)) {
    throw new TypeError(`${label} must be an integer number of millimes, got ${String(value)}`);
  }
}

/** `4500` → `"4,500 DT"` (fr/en) or `"4,500 د.ت"` (ar). Western digits in every locale. */
export function formatTND(
  millimes: Millimes,
  locale: MoneyLocale | string = 'fr',
  options: FormatTNDOptions = {},
): string {
  assertMillimes(millimes);
  const { symbol = true, trimZeros = false } = options;
  const negative = millimes < 0;
  const abs = negative ? -millimes : millimes;
  const dinars = Math.trunc(abs / MILLIMES_PER_DINAR);
  const rest = abs % MILLIMES_PER_DINAR;
  let out = String(dinars);
  if (!(trimZeros && rest === 0)) out += ',' + String(rest).padStart(3, '0');
  if (negative) out = '-' + out;
  if (!symbol) return out;
  return `${out} ${currencySymbol(locale)}`;
}

export function currencySymbol(locale: MoneyLocale | string = 'fr'): string {
  return locale === 'ar' ? 'د.ت' : 'DT';
}

const ARABIC_INDIC_ZERO = 0x0660;
const EXTENDED_ARABIC_INDIC_ZERO = 0x06f0;

function toWesternDigits(input: string): string {
  let out = '';
  for (const ch of input) {
    const code = ch.codePointAt(0) ?? 0;
    if (code >= ARABIC_INDIC_ZERO && code <= ARABIC_INDIC_ZERO + 9) {
      out += String(code - ARABIC_INDIC_ZERO);
    } else if (code >= EXTENDED_ARABIC_INDIC_ZERO && code <= EXTENDED_ARABIC_INDIC_ZERO + 9) {
      out += String(code - EXTENDED_ARABIC_INDIC_ZERO);
    } else if (ch === '٫') {
      out += ','; // Arabic decimal separator
    } else {
      out += ch;
    }
  }
  return out;
}

/**
 * Parses user input into millimes. Accepts `"4,500"`, `"4.5"`, `"4,5"`, `"12"`, `"12 DT"`, `"4,500 د.ت"`.
 * The separator (`,` or `.`) is always a decimal separator (TND has 3 decimals, so `4,500` is 4 dinars 500).
 * Returns `null` for anything else (negative numbers, more than 3 decimals, garbage).
 */
export function parseTND(input: string | null | undefined): Millimes | null {
  if (typeof input !== 'string') return null;
  let s = toWesternDigits(input).trim();
  // strip currency suffix/prefix
  s = s.replace(/(د\.?\s?ت\.?|dt|tnd|dinars?)/gi, '').trim();
  // strip inner spaces (thin, non-breaking, regular) used as thousands separators
  s = s.replace(/\s/g, '');
  const match = /^(\d{1,7})(?:[.,](\d{1,3}))?$/.exec(s);
  if (!match) return null;
  const dinarsStr = match[1] ?? '0';
  const fracStr = (match[2] ?? '').padEnd(3, '0');
  const dinars = Number.parseInt(dinarsStr, 10);
  const frac = Number.parseInt(fracStr, 10);
  return dinars * MILLIMES_PER_DINAR + frac;
}

/** Like {@link parseTND} but throws on invalid input. */
export function parseTNDOrThrow(input: string): Millimes {
  const value = parseTND(input);
  if (value === null) throw new RangeError(`Invalid TND amount: "${input}"`);
  return value;
}

/** Value for a TND input mask: `4500` → `"4,500"`. */
export function toTNDInput(millimes: Millimes): string {
  return formatTND(millimes, 'fr', { symbol: false });
}

/** Integer division rounding half away from zero. `den` must be > 0. */
export function divRound(num: number, den: number): number {
  if (!Number.isSafeInteger(num) || !Number.isSafeInteger(den) || den <= 0) {
    throw new RangeError('divRound expects safe integers and a positive denominator');
  }
  const sign = num < 0 ? -1 : 1;
  const abs = num < 0 ? -num : num;
  const q = Math.trunc(abs / den);
  const r = abs % den;
  return sign * (r * 2 >= den ? q + 1 : q);
}

/**
 * Converts a percentage that may carry up to 2 decimals (e.g. `7.5`) into integer basis points (750).
 * The percentage is a rate, not a money amount, so reading it from a float is acceptable; the result is an integer.
 */
export function percentToBasisPoints(percent: number): number {
  if (!Number.isFinite(percent)) throw new RangeError('percent must be finite');
  return Math.round(percent * 100);
}

/** `applyPercent(4500, 10)` → `4950`. Negative percentages decrease. Result is rounded to the millime, min 0. */
export function applyPercent(millimes: Millimes, percent: number): Millimes {
  assertMillimes(millimes);
  const bp = percentToBasisPoints(percent);
  const result = divRound(millimes * (10_000 + bp), 10_000);
  return result < 0 ? 0 : result;
}

/** The share of an amount: `percentOf(10000, 15)` → `1500`. */
export function percentOf(millimes: Millimes, percent: number): Millimes {
  assertMillimes(millimes);
  return divRound(millimes * percentToBasisPoints(percent), 10_000);
}

export type RoundingStep = 1 | 10 | 50 | 100 | 500 | 1000;

/** Rounds to the nearest multiple of `step` millimes (half rounds up): `roundToMillimes(4950, 100)` → `5000`. */
export function roundToMillimes(millimes: Millimes, step: RoundingStep | number): Millimes {
  assertMillimes(millimes);
  if (!Number.isSafeInteger(step) || step <= 0)
    throw new RangeError('step must be a positive integer');
  return divRound(millimes, step) * step;
}

export interface BulkPriceUpdate {
  mode: 'percent' | 'amount';
  /** Percent (e.g. 10 or -5) when mode is `percent`; millimes (may be negative) when mode is `amount`. */
  value: number;
  /** Optional rounding to the nearest 100 / 500 millimes. */
  roundTo?: RoundingStep | null;
}

/** Computes the new price for a bulk update (+X % or +X DT, optional rounding). Never below 0. */
export function applyBulkPriceUpdate(millimes: Millimes, update: BulkPriceUpdate): Millimes {
  assertMillimes(millimes);
  let next: number;
  if (update.mode === 'percent') {
    next = applyPercent(millimes, update.value);
  } else {
    assertMillimes(update.value, 'value');
    next = millimes + update.value;
  }
  if (update.roundTo) next = roundToMillimes(next, update.roundTo);
  return next < 0 ? 0 : next;
}

export function sumMillimes(values: Iterable<Millimes>): Millimes {
  let total = 0;
  for (const v of values) {
    assertMillimes(v);
    total += v;
  }
  return total;
}

export function lineTotal(unitMillimes: Millimes, qty: number): Millimes {
  assertMillimes(unitMillimes, 'unitMillimes');
  if (!Number.isSafeInteger(qty) || qty < 0)
    throw new RangeError('qty must be a non-negative integer');
  return unitMillimes * qty;
}

export interface PricedLine {
  /** Base unit price (item or variant) in millimes. */
  unitMillimes: Millimes;
  /** Extras of the selected options, per unit. */
  optionExtrasMillimes?: readonly Millimes[];
  qty: number;
}

/** Unit price including option extras. */
export function unitWithOptions(
  line: Pick<PricedLine, 'unitMillimes' | 'optionExtrasMillimes'>,
): Millimes {
  return line.unitMillimes + sumMillimes(line.optionExtrasMillimes ?? []);
}

export function orderTotal(lines: readonly PricedLine[]): Millimes {
  return sumMillimes(lines.map((l) => lineTotal(unitWithOptions(l), l.qty)));
}

/** Median of integer amounts, rounded to the millime. Returns null for an empty list. */
export function medianMillimes(values: readonly Millimes[]): Millimes | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? null;
  const lo = sorted[mid - 1] ?? 0;
  const hi = sorted[mid] ?? 0;
  return divRound(lo + hi, 2);
}
