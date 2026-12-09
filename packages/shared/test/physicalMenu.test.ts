import { describe, expect, it } from 'vitest';
import {
  canUseShortFormat,
  computeDigitKit,
  computePhysicalMenuPrice,
  computeSlotWidth,
  countTiles,
  detectLayoutChange,
  emptyTileCounts,
  isValidTiles,
  parseTileCounts,
  PhysicalMenuError,
  planSwapGuide,
  priceToTiles,
  slotKey,
  slotTileCount,
  suggestRefillKit,
  swapGuideDiff,
  tilesToDisplay,
  tilesToMillimes,
  tryPriceToTiles,
  trySwapGuideDiff,
  type TileCounts,
} from '../src';

const counts = (partial: Partial<TileCounts>): TileCounts => ({ ...emptyTileCounts(), ...partial });

function errorCode(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (err) {
    return err instanceof PhysicalMenuError ? err.code : 'OTHER';
  }
  return undefined;
}

describe('slot format', () => {
  it('computeSlotWidth: 1–2 dinar digits, 3 if any price ≥ 100 DT', () => {
    expect(computeSlotWidth([1800, 4500, 9900], 'full')).toBe(1);
    expect(computeSlotWidth([1800, 12000], 'full')).toBe(2);
    expect(computeSlotWidth([1800, 99999], 'full')).toBe(2);
    expect(computeSlotWidth([1800, 100000], 'full')).toBe(3);
    expect(computeSlotWidth([], 'full')).toBe(1);
    expect(computeSlotWidth([4500], 'full', { minDinarDigits: 2 })).toBe(2);
    expect(errorCode(() => computeSlotWidth([1_000_000], 'full'))).toBe('PRICE_TOO_LARGE');
    expect(errorCode(() => computeSlotWidth([4550], 'short'))).toBe('SHORT_FORMAT_PRECISION');
    expect(slotTileCount('full', 2)).toBe(5);
    expect(slotTileCount('short', 1)).toBe(2);
  });

  it('priceToTiles full format with leading blanks', () => {
    expect(priceToTiles(4500, 'full', 1)).toBe('4,500');
    expect(priceToTiles(4500, 'full', 2)).toBe('_4,500');
    expect(priceToTiles(12500, 'full', 2)).toBe('12,500');
    expect(priceToTiles(12500, 'full', 3)).toBe('_12,500');
    expect(priceToTiles(500, 'full', 2)).toBe('_0,500');
    expect(priceToTiles(50, 'full', 1)).toBe('0,050');
    expect(priceToTiles(125000, 'full', 3)).toBe('125,000');
  });

  it('priceToTiles short format (4,5 means 4,500 DT)', () => {
    expect(priceToTiles(4500, 'short', 1)).toBe('4,5');
    expect(priceToTiles(4000, 'short', 2)).toBe('_4,0');
    expect(priceToTiles(12000, 'short', 2)).toBe('12,0');
    expect(errorCode(() => priceToTiles(4550, 'short', 1))).toBe('SHORT_FORMAT_PRECISION');
    expect(canUseShortFormat([4500, 12000])).toBe(true);
    expect(canUseShortFormat([4500, 1850])).toBe(false);
  });

  it('overflow → SLOT_TOO_SMALL "slot too small, reprint needed"', () => {
    expect(errorCode(() => priceToTiles(10000, 'full', 1))).toBe('SLOT_TOO_SMALL');
    expect(() => priceToTiles(10000, 'full', 1)).toThrow(/slot too small, reprint needed/);
    const res = tryPriceToTiles(100000, 'full', 2);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('SLOT_TOO_SMALL');
      expect(res.message).toContain('slot too small, reprint needed');
    }
  });

  it('rejects invalid prices', () => {
    expect(errorCode(() => priceToTiles(-1, 'full', 1))).toBe('INVALID_PRICE');
    expect(errorCode(() => priceToTiles(4.5, 'full', 1))).toBe('INVALID_PRICE');
    expect(() => priceToTiles(4500, 'full', 0)).toThrow(RangeError);
  });

  it('tiles round-trip and validation', () => {
    for (const [price, format, width] of [
      [4500, 'full', 1],
      [4500, 'full', 2],
      [12500, 'full', 3],
      [4500, 'short', 2],
      [0, 'full', 1],
    ] as const) {
      const tiles = priceToTiles(price, format, width);
      expect(isValidTiles(tiles, format, width)).toBe(true);
      expect(tilesToMillimes(tiles, format)).toBe(price);
    }
    expect(isValidTiles('4,500', 'full', 2)).toBe(false);
    expect(isValidTiles('4_,500', 'full', 2)).toBe(false);
    expect(isValidTiles('__,500', 'full', 2)).toBe(false);
    expect(isValidTiles('45,00', 'full', 1)).toBe(false);
    expect(tilesToDisplay('_4,500')).toBe(' 4,500');
  });
});

describe('digit kit calculator', () => {
  it('counts each tile needed plus spares (+3 of each by default)', () => {
    // width 1: "4,500" "1,800" "5,000"
    const kit = computeDigitKit([4500, 1800, 5000], 'full');
    expect(kit.width).toBe(1);
    expect(kit.needed).toEqual(counts({ '0': 7, '1': 1, '4': 1, '5': 2, '8': 1 }));
    expect(kit.spares).toEqual(
      counts({
        '0': 3,
        '1': 3,
        '2': 3,
        '3': 3,
        '4': 3,
        '5': 3,
        '6': 3,
        '7': 3,
        '8': 3,
        '9': 3,
        _: 3,
      }),
    );
    expect(kit.total['0']).toBe(10);
    expect(kit.total['9']).toBe(3);
    expect(kit.slotCount).toBe(3);
    expect(kit.totalTiles).toBe(12 + 33);
  });

  it('counts leading blanks when prices have fewer digits than the slot', () => {
    // width 2: "_4,500" "12,000"
    const kit = computeDigitKit([4500, 12000], 'full', 0);
    expect(kit.width).toBe(2);
    expect(kit.needed).toEqual(counts({ _: 1, '4': 1, '5': 1, '0': 5, '1': 1, '2': 1 }));
    expect(kit.total).toEqual(kit.needed);
    expect(kit.totalTiles).toBe(10);
  });

  it('short format, custom spare, copies and forced width', () => {
    const kit = computeDigitKit([4500, 3000], 'short', 2, { copies: 10, spareBlanks: false });
    expect(kit.needed).toEqual(counts({ '4': 10, '5': 10, '3': 10, '0': 10 }));
    expect(kit.spares._).toBe(0);
    expect(kit.spares['7']).toBe(2);
    expect(kit.slotCount).toBe(20);
    const wide = computeDigitKit([4500], 'full', 0, { width: 2 });
    expect(wide.needed._).toBe(1);
  });

  it('propagates errors', () => {
    expect(errorCode(() => computeDigitKit([4550], 'short'))).toBe('SHORT_FORMAT_PRECISION');
    expect(errorCode(() => computeDigitKit([12000], 'full', 3, { width: 1 }))).toBe(
      'SLOT_TOO_SMALL',
    );
    expect(() => computeDigitKit([1000], 'full', -1)).toThrow(RangeError);
  });

  it('countTiles / parseTileCounts', () => {
    expect(countTiles('_4,500')).toEqual(counts({ _: 1, '4': 1, '5': 1, '0': 2 }));
    expect(parseTileCounts({ '5': 2, _: 1, x: 9, '3': -1, '4': 'a' })).toEqual(
      counts({ '5': 2, _: 1 }),
    );
    expect(parseTileCounts(null)).toEqual(emptyTileCounts());
  });
});

describe('Swap Guide diff', () => {
  it('4,500 → 5,000: swap tile 1 "4"→"5" and tile 3 "5"→"0"', () => {
    const diff = swapGuideDiff('4,500', 5000, 'full', 1);
    expect(diff.newTiles).toBe('5,000');
    expect(diff.changed).toBe(true);
    expect(diff.swaps).toEqual([
      { position: 1, remove: '4', add: '5' },
      { position: 3, remove: '5', add: '0' },
    ]);
  });

  it('12,000 → 9,500 with a leading blank', () => {
    const diff = swapGuideDiff('12,000', 9500, 'full', 2);
    expect(diff.newTiles).toBe('_9,500');
    expect(diff.swaps).toEqual([
      { position: 1, remove: '1', add: '_' },
      { position: 2, remove: '2', add: '9' },
      { position: 4, remove: '0', add: '5' },
    ]);
  });

  it('9,500 → 10,000 overflows the slot → error "slot too small, reprint needed"', () => {
    expect(errorCode(() => swapGuideDiff('9,500', 10000, 'full', 1))).toBe('SLOT_TOO_SMALL');
    expect(() => swapGuideDiff('9,500', 10000, 'full', 1)).toThrow(
      'slot too small, reprint needed',
    );
    const res = trySwapGuideDiff('9,500', 10000, 'full', 1);
    expect(res).toMatchObject({ ok: false, code: 'SLOT_TOO_SMALL' });
    // with a 2-digit slot the same change is a plain swap
    expect(swapGuideDiff('_9,500', 10000, 'full', 2).swaps).toEqual([
      { position: 1, remove: '_', add: '1' },
      { position: 2, remove: '9', add: '0' },
      { position: 4, remove: '5', add: '0' },
    ]);
  });

  it('no change, short format and invalid input', () => {
    expect(swapGuideDiff('4,500', 4500, 'full', 1)).toMatchObject({ changed: false, swaps: [] });
    expect(swapGuideDiff('4,5', 5000, 'short', 1).swaps).toEqual([
      { position: 1, remove: '4', add: '5' },
      { position: 3, remove: '5', add: '0' },
    ]);
    expect(errorCode(() => swapGuideDiff('4,5', 4550, 'short', 1))).toBe('SHORT_FORMAT_PRECISION');
    expect(errorCode(() => swapGuideDiff('4,500', 5000, 'full', 2))).toBe('INVALID_TILES');
    expect(errorCode(() => swapGuideDiff('garbage', 5000, 'full', 1))).toBe('INVALID_TILES');
  });

  it('planSwapGuide aggregates tiles needed vs the spare kit (removed tiles return to the pool)', () => {
    const spare = counts({
      '0': 3,
      '1': 3,
      '2': 3,
      '3': 3,
      '4': 3,
      '5': 3,
      '6': 3,
      '7': 3,
      '8': 3,
      '9': 3,
      _: 3,
    });
    const plan = planSwapGuide(
      [
        { slotId: 'a', currentTiles: '_4,500', newMillimes: 5000 }, // 4→5, 5→0
        { slotId: 'b', currentTiles: '12,000', newMillimes: 9500 }, // 1→_, 2→9, 0→5
        { slotId: 'c', currentTiles: '_3,000', newMillimes: 3500 }, // 0→5
        { slotId: 'd', currentTiles: '_1,800', newMillimes: 1800 }, // unchanged
      ],
      'full',
      2,
      spare,
    );
    expect(plan.outOfSyncCount).toBe(3);
    expect(plan.errorCount).toBe(0);
    expect(plan.tilesNeeded).toEqual(counts({ '5': 3, '0': 1, _: 1, '9': 1 }));
    expect(plan.tilesReleased).toEqual(counts({ '4': 1, '5': 1, '1': 1, '2': 1, '0': 2 }));
    // spares: 5 → 3 + 1 − 3 = 1 ; 0 → 3 + 2 − 1 = 4 ; 4 → 4 ; 9 → 2 ; _ → 2
    expect(plan.remainingSpares).toMatchObject({
      '5': 1,
      '0': 4,
      '4': 4,
      '9': 2,
      _: 2,
      '1': 4,
      '2': 4,
    });
    expect(plan.needsRefill).toBe(false);
    expect(plan.slots[3]).toMatchObject({ ok: true, diff: { changed: false } });
  });

  it('detects when spares run out and suggests a refill kit', () => {
    const spare = counts({ '5': 1 });
    const plan = planSwapGuide(
      [
        { slotId: 'a', currentTiles: '3,000', newMillimes: 3500 },
        { slotId: 'b', currentTiles: '4,000', newMillimes: 4500 },
        { slotId: 'c', currentTiles: '6,000', newMillimes: 6500 },
      ],
      'full',
      1,
      spare,
    );
    expect(plan.needsRefill).toBe(true);
    expect(plan.shortfall).toEqual(counts({ '5': 2 }));
    expect(plan.remainingSpares['0']).toBe(3);
    expect(plan.remainingSpares['5']).toBe(0);
    expect(suggestRefillKit(plan.shortfall)).toEqual(counts({ '5': 5 }));
    expect(suggestRefillKit(plan.shortfall, 0)).toEqual(counts({ '5': 2 }));
  });

  it('reports slots that need a reprint and multiplies by copies', () => {
    const plan = planSwapGuide(
      [
        { slotId: 'a', currentTiles: '9,500', newMillimes: 10000 },
        { slotId: 'b', currentTiles: '4,500', newMillimes: 4000, copies: 12 },
      ],
      'full',
      1,
      emptyTileCounts(),
    );
    expect(plan.errorCount).toBe(1);
    expect(plan.outOfSyncCount).toBe(2);
    expect(plan.slots[0]).toMatchObject({ ok: false, code: 'SLOT_TOO_SMALL' });
    expect(plan.tilesNeeded['0']).toBe(12);
    expect(plan.tilesReleased['5']).toBe(12);
    expect(plan.shortfall['0']).toBe(12);
  });
});

describe('layout change & pricing', () => {
  it('detectLayoutChange', () => {
    expect(detectLayoutChange(['a', 'b'], ['a', 'b'])).toEqual({
      added: [],
      removed: [],
      changed: false,
    });
    expect(detectLayoutChange(['a', 'b'], ['a', 'c'])).toEqual({
      added: ['c'],
      removed: ['b'],
      changed: true,
    });
    expect(slotKey('item1')).toBe('item1');
    expect(slotKey('item1', 'v2')).toBe('item1:v2');
  });

  it('computePhysicalMenuPrice uses integer math and applies the plan discount', () => {
    const price = computePhysicalMenuPrice({
      basePriceMillimes: 45_000,
      sizeMultiplierPercent: 260,
      materialMultiplierPercent: 140,
      quantity: 2,
      tileCount: 120,
      tileUnitMillimes: 150,
      discountPercent: 10,
      shippingMillimes: 8_000,
    });
    expect(price.unitMillimes).toBe(163_800);
    expect(price.printMillimes).toBe(327_600);
    expect(price.tilesMillimes).toBe(18_000);
    expect(price.subtotalMillimes).toBe(345_600);
    expect(price.discountMillimes).toBe(34_560);
    expect(price.totalMillimes).toBe(319_040);
    for (const v of Object.values(price)) expect(Number.isInteger(v)).toBe(true);
    expect(() => computePhysicalMenuPrice({ basePriceMillimes: 1000, quantity: 0 })).toThrow(
      RangeError,
    );
  });
});
