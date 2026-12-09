/**
 * Physical menu price slots, digit kit calculator and Swap Guide diff (spec §8).
 *
 * A slot shows a price with removable digit tiles. Its content is stored as a "tiles string":
 *   - `full`  format `DD,MMM` → e.g. `"12,500"`, `"_4,500"` (leading blank tile `_`)
 *   - `short` format `DD,M`   → e.g. `"4,5"` (meaning 4,500 DT), `"12,0"`
 * The comma is printed on the board (fixed, not a tile) but is kept in the string so that
 * positions match what the owner sees: position 1 is the leftmost character, the comma counts.
 * Example (spec): `4,500 → 5,000` = swap position 1 "4"→"5" and position 3 "5"→"0".
 *
 * `width` everywhere = number of dinar digits of the slot (1–3), fixed per physical menu.
 */
import { DEFAULT_SPARE_KIT, type PriceSlotFormat } from './constants/domain';
import { divRound, type Millimes } from './money';

export const BLANK_TILE = '_';
export const TILE_COMMA = ',';
export const TILE_CHARS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', BLANK_TILE] as const;
export type TileChar = (typeof TILE_CHARS)[number];
export type TileCounts = Record<TileChar, number>;

export const MAX_DINAR_DIGITS = 3;

export type PhysicalMenuErrorCode =
  /** The new price needs more dinar digits than the slot has. */
  | 'SLOT_TOO_SMALL'
  /** The price is not a multiple of 100 millimes, so `DD,M` cannot show it. */
  | 'SHORT_FORMAT_PRECISION'
  /** Price ≥ 1000 DT: no slot is that wide. */
  | 'PRICE_TOO_LARGE'
  | 'INVALID_PRICE'
  | 'INVALID_TILES';

export const PHYSICAL_MENU_ERROR_MESSAGES: Record<PhysicalMenuErrorCode, string> = {
  SLOT_TOO_SMALL: 'slot too small, reprint needed',
  SHORT_FORMAT_PRECISION:
    'price cannot be shown in short format (needs a multiple of 100 millimes)',
  PRICE_TOO_LARGE: 'price too large for a price slot (max 999,999 DT)',
  INVALID_PRICE: 'price must be a non-negative integer number of millimes',
  INVALID_TILES: 'tiles do not match the slot format',
};

export class PhysicalMenuError extends Error {
  readonly code: PhysicalMenuErrorCode;
  constructor(code: PhysicalMenuErrorCode, detail?: string) {
    super(
      detail
        ? `${PHYSICAL_MENU_ERROR_MESSAGES[code]} (${detail})`
        : PHYSICAL_MENU_ERROR_MESSAGES[code],
    );
    this.name = 'PhysicalMenuError';
    this.code = code;
  }
}

export function isPhysicalMenuError(err: unknown): err is PhysicalMenuError {
  return err instanceof PhysicalMenuError;
}

export type Result<T> =
  { ok: true; value: T } | { ok: false; code: PhysicalMenuErrorCode; message: string };

function attempt<T>(fn: () => T): Result<T> {
  try {
    return { ok: true, value: fn() };
  } catch (err) {
    if (isPhysicalMenuError(err)) return { ok: false, code: err.code, message: err.message };
    throw err;
  }
}

/** Number of millimes digits shown by a format: 3 for `full`, 1 for `short`. */
export function fractionDigits(format: PriceSlotFormat): 1 | 3 {
  return format === 'short' ? 1 : 3;
}

/** Number of physical tiles in one slot (the comma is not a tile). */
export function slotTileCount(format: PriceSlotFormat, width: number): number {
  return width + fractionDigits(format);
}

/** Length of the tiles string (tiles + the fixed comma). */
export function slotStringLength(format: PriceSlotFormat, width: number): number {
  return slotTileCount(format, width) + 1;
}

function assertPrice(millimes: Millimes): void {
  if (!Number.isSafeInteger(millimes) || millimes < 0)
    throw new PhysicalMenuError('INVALID_PRICE', String(millimes));
}

function assertWidth(width: number): void {
  if (!Number.isInteger(width) || width < 1 || width > MAX_DINAR_DIGITS) {
    throw new RangeError(`slot width must be 1–${MAX_DINAR_DIGITS} dinar digits, got ${width}`);
  }
}

function dinarDigitsOf(millimes: Millimes): number {
  return String(Math.trunc(millimes / 1000)).length;
}

export interface SlotWidthOptions {
  /**
   * Minimum dinar digits. Default 1 (spec: width = max digits on that menu). Pass 2 to leave headroom
   * so a 9,500 → 10,000 increase does not force a reprint.
   */
  minDinarDigits?: number;
}

/**
 * Slot width (dinar digits) for a physical menu: fixed by the largest price —
 * 1–2 digits, 3 if any price ≥ 100 DT. Throws `PRICE_TOO_LARGE` above 999,999 DT.
 */
export function computeSlotWidth(
  prices: readonly Millimes[],
  format: PriceSlotFormat,
  options: SlotWidthOptions = {},
): number {
  let width = Math.max(1, Math.min(MAX_DINAR_DIGITS, options.minDinarDigits ?? 1));
  for (const p of prices) {
    assertPrice(p);
    const digits = dinarDigitsOf(p);
    if (digits > MAX_DINAR_DIGITS) throw new PhysicalMenuError('PRICE_TOO_LARGE', `${p} millimes`);
    if (digits > width) width = digits;
  }
  // `format` does not change the dinar width; the parameter keeps the call site explicit and
  // lets us validate short-format precision early.
  if (format === 'short') {
    for (const p of prices) {
      if (p % 100 !== 0) throw new PhysicalMenuError('SHORT_FORMAT_PRECISION', `${p} millimes`);
    }
  }
  return width;
}

/** True when every price can be shown in `short` format (multiples of 100 millimes). */
export function canUseShortFormat(prices: readonly Millimes[]): boolean {
  return prices.every((p) => Number.isSafeInteger(p) && p >= 0 && p % 100 === 0);
}

/**
 * Tiles string for a price: `priceToTiles(4500, 'full', 2)` → `"_4,500"`, `priceToTiles(4500, 'short', 1)` → `"4,5"`.
 * Throws {@link PhysicalMenuError} `SLOT_TOO_SMALL` ("slot too small, reprint needed") when the price needs
 * more dinar digits than `width`, and `SHORT_FORMAT_PRECISION` when `short` cannot represent it.
 */
export function priceToTiles(millimes: Millimes, format: PriceSlotFormat, width: number): string {
  assertPrice(millimes);
  assertWidth(width);
  const dinars = String(Math.trunc(millimes / 1000));
  if (dinars.length > width) {
    throw new PhysicalMenuError(
      'SLOT_TOO_SMALL',
      `${dinars.length} dinar digits needed, slot has ${width}`,
    );
  }
  const rest = millimes % 1000;
  let fraction: string;
  if (format === 'short') {
    if (rest % 100 !== 0)
      throw new PhysicalMenuError('SHORT_FORMAT_PRECISION', `${millimes} millimes`);
    fraction = String(rest / 100);
  } else {
    fraction = String(rest).padStart(3, '0');
  }
  return dinars.padStart(width, BLANK_TILE) + TILE_COMMA + fraction;
}

/** Non-throwing variant of {@link priceToTiles}. */
export function tryPriceToTiles(
  millimes: Millimes,
  format: PriceSlotFormat,
  width: number,
): Result<string> {
  return attempt(() => priceToTiles(millimes, format, width));
}

/** Validates the shape of a tiles string for a slot (`_` blanks only before the first dinar digit). */
export function isValidTiles(tiles: string, format: PriceSlotFormat, width: number): boolean {
  if (tiles.length !== slotStringLength(format, width)) return false;
  const re = new RegExp(`^_{0,${width - 1}}\\d{1,${width}},\\d{${fractionDigits(format)}}$`);
  return re.test(tiles) && tiles.indexOf(TILE_COMMA) === width;
}

/** Reads the price shown by a tiles string: `tilesToMillimes("_4,500", 'full')` → `4500`. */
export function tilesToMillimes(tiles: string, format: PriceSlotFormat): Millimes {
  const m = /^_*(\d+),(\d+)$/.exec(tiles);
  if (!m || (m[2] ?? '').length !== fractionDigits(format))
    throw new PhysicalMenuError('INVALID_TILES', tiles);
  const dinars = Number.parseInt(m[1] ?? '0', 10);
  const frac = Number.parseInt(m[2] ?? '0', 10);
  return dinars * 1000 + (format === 'short' ? frac * 100 : frac);
}

/** Human display of a tiles string: blanks become spaces (`"_4,500"` → `" 4,500"`). */
export function tilesToDisplay(tiles: string): string {
  return tiles.split(BLANK_TILE).join(' ');
}

export function emptyTileCounts(): TileCounts {
  return { '0': 0, '1': 0, '2': 0, '3': 0, '4': 0, '5': 0, '6': 0, '7': 0, '8': 0, '9': 0, _: 0 };
}

function isTileChar(ch: string): ch is TileChar {
  return (TILE_CHARS as readonly string[]).includes(ch);
}

/** Counts the tiles (digits and blanks; the comma is ignored) in a tiles string. */
export function countTiles(tiles: string, into: TileCounts = emptyTileCounts()): TileCounts {
  for (const ch of tiles) {
    if (isTileChar(ch)) into[ch] += 1;
  }
  return into;
}

export function addTileCounts(a: TileCounts, b: TileCounts): TileCounts {
  const out = emptyTileCounts();
  for (const ch of TILE_CHARS) out[ch] = a[ch] + b[ch];
  return out;
}

export function totalTiles(counts: TileCounts): number {
  let total = 0;
  for (const ch of TILE_CHARS) total += counts[ch];
  return total;
}

/** Reads a `TileCounts` from untrusted JSON (e.g. `PhysicalMenuOrder.digitKit`). Missing keys become 0. */
export function parseTileCounts(json: unknown): TileCounts {
  const out = emptyTileCounts();
  if (typeof json !== 'object' || json === null) return out;
  const rec = json as Record<string, unknown>;
  for (const ch of TILE_CHARS) {
    const v = rec[ch];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) out[ch] = Math.floor(v);
  }
  return out;
}

export interface DigitKitOptions {
  /** Slot width; computed from the prices when omitted. */
  width?: number;
  /** Number of identical printed copies (e.g. 12 table stands): needed tiles are multiplied. Default 1. */
  copies?: number;
  /** Include spare blank tiles as well (needed when a price loses a digit). Default true. */
  spareBlanks?: boolean;
}

export interface DigitKit {
  format: PriceSlotFormat;
  width: number;
  /** Tiles needed to display all current prices (across all copies). */
  needed: TileCounts;
  /** Spare tiles shipped on top (default +3 of each digit). */
  spares: TileCounts;
  /** needed + spares: what the print partner produces. */
  total: TileCounts;
  /** Number of price slots (prices × copies). */
  slotCount: number;
  totalTiles: number;
}

/**
 * Digit kit for a physical menu: how many of each tile 0–9 (plus blanks) are needed to show all
 * current prices, plus a spare kit (default +3 of each digit, configurable).
 */
export function computeDigitKit(
  prices: readonly Millimes[],
  format: PriceSlotFormat,
  spare: number = DEFAULT_SPARE_KIT,
  options: DigitKitOptions = {},
): DigitKit {
  if (!Number.isInteger(spare) || spare < 0)
    throw new RangeError('spare must be a non-negative integer');
  const copies = options.copies ?? 1;
  if (!Number.isInteger(copies) || copies < 1)
    throw new RangeError('copies must be a positive integer');
  const width = options.width ?? computeSlotWidth(prices, format);
  const needed = emptyTileCounts();
  for (const p of prices) countTiles(priceToTiles(p, format, width), needed);
  if (copies > 1) for (const ch of TILE_CHARS) needed[ch] *= copies;
  const spares = emptyTileCounts();
  for (const ch of TILE_CHARS) {
    if (ch === BLANK_TILE && options.spareBlanks === false) continue;
    spares[ch] = spare;
  }
  const total = addTileCounts(needed, spares);
  return {
    format,
    width,
    needed,
    spares,
    total,
    slotCount: prices.length * copies,
    totalTiles: totalTiles(total),
  };
}

export interface TileSwap {
  /** 1-based position in the tiles string, counting the fixed comma (matches what the owner sees). */
  position: number;
  /** Tile to take off (`_` = a blank tile). */
  remove: TileChar;
  /** Tile to put on (`_` = a blank tile). */
  add: TileChar;
}

export interface SwapDiff {
  currentTiles: string;
  newTiles: string;
  newMillimes: Millimes;
  swaps: TileSwap[];
  changed: boolean;
}

/**
 * Tile swaps needed to turn `currentTiles` into the display of `newMillimes`.
 *   swapGuideDiff("4,500", 5000, 'full', 1)  → swaps [{1,'4'→'5'}, {3,'5'→'0'}]
 *   swapGuideDiff("12,000", 9500, 'full', 2) → new "_9,500": [{1,'1'→'_'}, {2,'2'→'9'}, {4,'0'→'5'}]
 *   swapGuideDiff("9,500", 10000, 'full', 1) → throws SLOT_TOO_SMALL ("slot too small, reprint needed")
 */
export function swapGuideDiff(
  currentTiles: string,
  newMillimes: Millimes,
  format: PriceSlotFormat,
  width: number,
): SwapDiff {
  assertWidth(width);
  if (!isValidTiles(currentTiles, format, width))
    throw new PhysicalMenuError('INVALID_TILES', currentTiles);
  const newTiles = priceToTiles(newMillimes, format, width);
  const swaps: TileSwap[] = [];
  for (let i = 0; i < newTiles.length; i++) {
    const from = currentTiles.charAt(i);
    const to = newTiles.charAt(i);
    if (from === to || !isTileChar(from) || !isTileChar(to)) continue;
    swaps.push({ position: i + 1, remove: from, add: to });
  }
  return { currentTiles, newTiles, newMillimes, swaps, changed: swaps.length > 0 };
}

/** Non-throwing variant of {@link swapGuideDiff}. */
export function trySwapGuideDiff(
  currentTiles: string,
  newMillimes: Millimes,
  format: PriceSlotFormat,
  width: number,
): Result<SwapDiff> {
  return attempt(() => swapGuideDiff(currentTiles, newMillimes, format, width));
}

export interface SwapSlotInput {
  slotId: string;
  /** Tiles currently on the board (`PhysicalMenuSlot.currentTiles`). */
  currentTiles: string;
  /** Current digital price. */
  newMillimes: Millimes;
  /** Number of physical copies of this slot (e.g. one per table stand). Default 1. */
  copies?: number;
}

export type SwapSlotResult<T extends SwapSlotInput = SwapSlotInput> =
  | { slot: T; ok: true; diff: SwapDiff }
  | { slot: T; ok: false; code: PhysicalMenuErrorCode; message: string };

export interface SwapPlan<T extends SwapSlotInput = SwapSlotInput> {
  /** One entry per input slot, in order (including slots already in sync: `diff.changed === false`). */
  slots: SwapSlotResult<T>[];
  /** Number of slots whose tiles differ from the digital price (the "Out of sync (n prices)" count). */
  outOfSyncCount: number;
  /** Slots that cannot be updated by hand (slot too small…): reprint needed. */
  errorCount: number;
  /** Tiles to put on, across all swaps. */
  tilesNeeded: TileCounts;
  /** Tiles taken off, across all swaps (they go back to the spare pool). */
  tilesReleased: TileCounts;
  /** Spare kit after the swaps: spares + released − needed, floored at 0. */
  remainingSpares: TileCounts;
  /** Tiles missing even after reusing the released ones. */
  shortfall: TileCounts;
  /** True when at least one tile is missing → offer "Order a refill kit". */
  needsRefill: boolean;
}

/**
 * Builds the whole Swap Guide for a physical menu: per-slot swaps plus the running tile count
 * against the spare kit. Removed tiles return to the spare pool, so only the net need matters.
 */
export function planSwapGuide<T extends SwapSlotInput>(
  slots: readonly T[],
  format: PriceSlotFormat,
  width: number,
  spareInventory: TileCounts,
): SwapPlan<T> {
  const tilesNeeded = emptyTileCounts();
  const tilesReleased = emptyTileCounts();
  const results: SwapSlotResult<T>[] = [];
  let outOfSyncCount = 0;
  let errorCount = 0;
  for (const slot of slots) {
    const res = trySwapGuideDiff(slot.currentTiles, slot.newMillimes, format, width);
    if (!res.ok) {
      errorCount += 1;
      outOfSyncCount += 1;
      results.push({ slot, ok: false, code: res.code, message: res.message });
      continue;
    }
    const copies = Math.max(1, slot.copies ?? 1);
    if (res.value.changed) outOfSyncCount += 1;
    for (const swap of res.value.swaps) {
      tilesNeeded[swap.add] += copies;
      tilesReleased[swap.remove] += copies;
    }
    results.push({ slot, ok: true, diff: res.value });
  }
  const remainingSpares = emptyTileCounts();
  const shortfall = emptyTileCounts();
  let needsRefill = false;
  for (const ch of TILE_CHARS) {
    const net = spareInventory[ch] + tilesReleased[ch] - tilesNeeded[ch];
    if (net < 0) {
      shortfall[ch] = -net;
      needsRefill = true;
    } else {
      remainingSpares[ch] = net;
    }
  }
  return {
    slots: results,
    outOfSyncCount,
    errorCount,
    tilesNeeded,
    tilesReleased,
    remainingSpares,
    shortfall,
    needsRefill,
  };
}

/** Refill kit to order: the missing tiles plus a fresh spare set for each missing tile type. */
export function suggestRefillKit(
  shortfall: TileCounts,
  spare: number = DEFAULT_SPARE_KIT,
): TileCounts {
  const out = emptyTileCounts();
  for (const ch of TILE_CHARS) {
    if (shortfall[ch] > 0) out[ch] = shortfall[ch] + spare;
  }
  return out;
}

export interface LayoutChange {
  /** Items now on the digital menu that have no slot on the board. */
  added: string[];
  /** Slots whose item no longer exists (or is no longer selected). */
  removed: string[];
  changed: boolean;
}

/**
 * Detects "Layout changed — reorder or print an add-on sticker": compares the item/variant keys
 * printed on the board with the keys the same selection would contain today.
 */
export function detectLayoutChange(
  printedKeys: readonly string[],
  currentKeys: readonly string[],
): LayoutChange {
  const printed = new Set(printedKeys);
  const current = new Set(currentKeys);
  const added = [...current].filter((k) => !printed.has(k));
  const removed = [...printed].filter((k) => !current.has(k));
  return { added, removed, changed: added.length > 0 || removed.length > 0 };
}

/** Stable key of a slot target: an item, or one of its variants. */
export function slotKey(itemId: string, variantId?: string | null): string {
  return variantId ? `${itemId}:${variantId}` : itemId;
}

export interface PhysicalMenuPriceInput {
  /** Template base price for the reference size and material, per unit. */
  basePriceMillimes: Millimes;
  /** Size multiplier in percent (100 = reference size). */
  sizeMultiplierPercent?: number;
  /** Material multiplier in percent (100 = reference material). */
  materialMultiplierPercent?: number;
  quantity: number;
  /** Total number of tiles in the digit kit (needed + spares). */
  tileCount?: number;
  /** Price of one digit tile. */
  tileUnitMillimes?: Millimes;
  /** Plan discount in percent (premium). */
  discountPercent?: number;
  shippingMillimes?: Millimes;
}

export interface PhysicalMenuPrice {
  unitMillimes: Millimes;
  printMillimes: Millimes;
  tilesMillimes: Millimes;
  subtotalMillimes: Millimes;
  discountMillimes: Millimes;
  shippingMillimes: Millimes;
  totalMillimes: Millimes;
}

/** Server-side price of a physical menu order: template × size × material × quantity + tiles − plan discount + shipping. */
export function computePhysicalMenuPrice(input: PhysicalMenuPriceInput): PhysicalMenuPrice {
  if (!Number.isInteger(input.quantity) || input.quantity < 1)
    throw new RangeError('quantity must be ≥ 1');
  const size = Math.round(input.sizeMultiplierPercent ?? 100);
  const material = Math.round(input.materialMultiplierPercent ?? 100);
  const unitMillimes = divRound(input.basePriceMillimes * size * material, 10_000);
  const printMillimes = unitMillimes * input.quantity;
  const tilesMillimes = (input.tileCount ?? 0) * (input.tileUnitMillimes ?? 0);
  const subtotalMillimes = printMillimes + tilesMillimes;
  const discountBp = Math.round((input.discountPercent ?? 0) * 100);
  const discountMillimes = divRound(subtotalMillimes * discountBp, 10_000);
  const shippingMillimes = input.shippingMillimes ?? 0;
  return {
    unitMillimes,
    printMillimes,
    tilesMillimes,
    subtotalMillimes,
    discountMillimes,
    shippingMillimes,
    totalMillimes: subtotalMillimes - discountMillimes + shippingMillimes,
  };
}

/** Seed defaults for the admin pricing config of physical menus. */
export const DEFAULT_PHYSICAL_MENU_PRICING = {
  tileUnitMillimes: 150,
  shippingMillimes: 8_000,
  sizeMultiplierPercent: { A6: 40, A5: 60, A4: 100, A3: 160, A2: 260, A1: 420, custom: 500 },
  materialMultiplierPercent: {
    laminated_card: 100,
    pvc_forex: 140,
    acrylic: 220,
    vinyl_sticker: 80,
  },
  spareKit: DEFAULT_SPARE_KIT,
} as const;
