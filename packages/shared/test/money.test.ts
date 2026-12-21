import { describe, expect, it } from 'vitest';
import {
  applyBulkPriceUpdate,
  applyPercent,
  derivePriceLevel,
  divRound,
  effectivePriceLevel,
  formatTND,
  lineTotal,
  medianMillimes,
  orderTotal,
  parseTND,
  parseTNDOrThrow,
  percentOf,
  priceLevelLabel,
  roundToMillimes,
  sumMillimes,
  toTNDInput,
} from '../src';

describe('formatTND', () => {
  it('formats millimes with 3 decimals and the DT symbol (fr/en)', () => {
    expect(formatTND(4500, 'fr')).toBe('4,500 DT');
    expect(formatTND(4500, 'en')).toBe('4,500 DT');
    expect(formatTND(12000)).toBe('12,000 DT');
    expect(formatTND(50)).toBe('0,050 DT');
    expect(formatTND(0)).toBe('0,000 DT');
    expect(formatTND(1234567)).toBe('1234,567 DT');
  });

  it('uses the Arabic symbol with western digits in ar', () => {
    expect(formatTND(4500, 'ar')).toBe('4,500 د.ت');
  });

  it('supports options and negative amounts', () => {
    expect(formatTND(4500, 'fr', { symbol: false })).toBe('4,500');
    expect(formatTND(12000, 'fr', { trimZeros: true })).toBe('12 DT');
    expect(formatTND(12500, 'fr', { trimZeros: true })).toBe('12,500 DT');
    expect(formatTND(-1500)).toBe('-1,500 DT');
    expect(toTNDInput(1800)).toBe('1,800');
  });

  it('rejects floats', () => {
    expect(() => formatTND(4.5)).toThrow(TypeError);
    expect(() => formatTND(Number.NaN)).toThrow(TypeError);
  });
});

describe('parseTND', () => {
  it('parses the accepted formats to integer millimes', () => {
    expect(parseTND('4,500')).toBe(4500);
    expect(parseTND('4.5')).toBe(4500);
    expect(parseTND('4,5')).toBe(4500);
    expect(parseTND('12')).toBe(12000);
    expect(parseTND('0,050')).toBe(50);
    expect(parseTND('1.8')).toBe(1800);
    expect(parseTND('  3,2 ')).toBe(3200);
    expect(parseTND('12 DT')).toBe(12000);
    expect(parseTND('4,500 د.ت')).toBe(4500);
    expect(parseTND('4,500 TND')).toBe(4500);
    expect(parseTND('٤,٥٠٠')).toBe(4500);
    expect(parseTND('0')).toBe(0);
  });

  it('never loses precision (no float math)', () => {
    expect(parseTND('0,1')).toBe(100);
    expect(parseTND('0,2')).toBe(200);
    expect(parseTND('1,005')).toBe(1005);
    expect(parseTND('19,99')).toBe(19990);
    expect(parseTND('9999999,999')).toBe(9999999999);
  });

  it('rejects garbage', () => {
    for (const bad of [
      '',
      ' ',
      'abc',
      '4,5000',
      '4,,5',
      '-3',
      '1e3',
      '4.5.1',
      ',5',
      '4,',
      'DT',
      '12 euros',
      '1 2,x',
    ]) {
      expect(parseTND(bad), bad).toBeNull();
    }
    expect(parseTND(null)).toBeNull();
    expect(parseTND(undefined)).toBeNull();
    expect(() => parseTNDOrThrow('nope')).toThrow(RangeError);
  });

  it('round-trips with formatTND', () => {
    for (const m of [0, 1, 50, 999, 1000, 1800, 4500, 12000, 123456]) {
      expect(parseTND(formatTND(m, 'fr'))).toBe(m);
      expect(parseTND(formatTND(m, 'ar'))).toBe(m);
    }
  });
});

describe('integer money math', () => {
  it('divRound rounds half away from zero', () => {
    expect(divRound(5, 2)).toBe(3);
    expect(divRound(4, 2)).toBe(2);
    expect(divRound(-5, 2)).toBe(-3);
    expect(divRound(1, 3)).toBe(0);
    expect(() => divRound(1, 0)).toThrow();
  });

  it('applyPercent', () => {
    expect(applyPercent(4500, 10)).toBe(4950);
    expect(applyPercent(4500, -10)).toBe(4050);
    expect(applyPercent(3333, 7.5)).toBe(3583); // 3582.975 → 3583
    expect(applyPercent(1000, -150)).toBe(0);
    expect(percentOf(10000, 15)).toBe(1500);
  });

  it('roundToMillimes rounds to the nearest 100 / 500', () => {
    expect(roundToMillimes(4950, 100)).toBe(5000);
    expect(roundToMillimes(4949, 100)).toBe(4900);
    expect(roundToMillimes(4950, 500)).toBe(5000);
    expect(roundToMillimes(4749, 500)).toBe(4500);
    expect(roundToMillimes(4750, 500)).toBe(5000);
    expect(roundToMillimes(4200, 500)).toBe(4000);
  });

  it('applyBulkPriceUpdate: +X% or +X DT with rounding, never negative', () => {
    expect(applyBulkPriceUpdate(4500, { mode: 'percent', value: 8, roundTo: 100 })).toBe(4900); // 4860 → 4900
    expect(applyBulkPriceUpdate(4500, { mode: 'percent', value: 8, roundTo: 500 })).toBe(5000);
    expect(applyBulkPriceUpdate(4500, { mode: 'amount', value: 500 })).toBe(5000);
    expect(applyBulkPriceUpdate(4500, { mode: 'amount', value: -300, roundTo: 500 })).toBe(4000);
    expect(applyBulkPriceUpdate(300, { mode: 'amount', value: -1000 })).toBe(0);
    expect(() => applyBulkPriceUpdate(4500, { mode: 'amount', value: 0.5 })).toThrow(TypeError);
  });

  it('sums and totals', () => {
    expect(sumMillimes([1800, 2200, 4500])).toBe(8500);
    expect(lineTotal(4500, 3)).toBe(13500);
    expect(
      orderTotal([
        { unitMillimes: 4500, optionExtrasMillimes: [500, 300], qty: 2 },
        { unitMillimes: 1800, qty: 1 },
      ]),
    ).toBe(12400);
    expect(() => sumMillimes([1.5])).toThrow(TypeError);
  });

  it('medianMillimes', () => {
    expect(medianMillimes([])).toBeNull();
    expect(medianMillimes([3000])).toBe(3000);
    expect(medianMillimes([1000, 5000, 3000])).toBe(3000);
    expect(medianMillimes([1000, 2000, 3000, 4500])).toBe(2500);
  });
});

describe('priceLevel', () => {
  it('derives 1–4 from the median of the section medians', () => {
    expect(derivePriceLevel([])).toBeNull();
    expect(derivePriceLevel([{ itemPricesMillimes: [] }])).toBeNull();
    // café: coffees ~2–4 DT, pastries ~4–6 DT
    expect(
      derivePriceLevel([
        { itemPricesMillimes: [1800, 2500, 3500] },
        { itemPricesMillimes: [4000, 5500, 6000] },
      ]),
    ).toBe(1);
    // casual: sandwiches ~9 DT, drinks ~4 DT, plates ~15 DT → section medians 4000, 9000, 15000 → 9000
    expect(
      derivePriceLevel([
        { itemPricesMillimes: [3500, 4000, 4500] },
        { itemPricesMillimes: [8000, 9000, 11000] },
        { itemPricesMillimes: [14000, 15000, 18000] },
      ]),
    ).toBe(2);
    expect(derivePriceLevel([{ itemPricesMillimes: [18000, 22000, 26000] }])).toBe(3);
    expect(derivePriceLevel([{ itemPricesMillimes: [35000, 48000, 60000] }])).toBe(4);
  });

  it('a long cheap drinks section does not hide expensive mains', () => {
    const drinks = { itemPricesMillimes: Array.from({ length: 40 }, () => 3000) };
    const mains = { itemPricesMillimes: [32000, 36000, 40000] };
    const grills = { itemPricesMillimes: [38000, 45000] };
    expect(derivePriceLevel([drinks, mains, grills])).toBe(4);
  });

  it('override wins', () => {
    expect(effectivePriceLevel(2, null)).toBe(2);
    expect(effectivePriceLevel(2, 4)).toBe(4);
    expect(effectivePriceLevel(null, undefined)).toBeNull();
    expect(effectivePriceLevel(7, null)).toBeNull();
  });

  it('names each price tier in the active language', () => {
    expect([1, 2, 3, 4].map(n => priceLevelLabel(n))).toEqual(['Économique', 'Modéré', 'Élevé', 'Très élevé']);
    expect(priceLevelLabel(2, 'en')).toBe('Moderate');
    expect(priceLevelLabel(4, 'ar')).toBe('مرتفع جدًا');
    expect(priceLevelLabel(5)).toBe('');
    expect(priceLevelLabel(null)).toBe('');
  });
});
