import {
  PAPER_SIZES_MM,
  slotTileCount,
  type PhysicalMenuFormat,
  type PhysicalMenuSize,
  type PriceSlotFormat,
} from '@ordery/shared';
import { clamp, resolveSizeMm, type SizeInput, type SizeMm } from './units';

/**
 * Template layout config (`PhysicalMenuTemplate.layout`). Structurally compatible with
 * `TemplateLayout` from `@ordery/shared` — pass the parsed JSON as is.
 */
export interface PdfTemplateLayout {
  /** Maximum number of columns (fewer are used when a column could not hold a price slot + text). */
  columns: number;
  /** Max price rows the template holds at its reference size (first entry of `sizes`). */
  capacity: number;
  orientation?: 'portrait' | 'landscape';
  /** Physical size of one digit tile in mm. Tiles keep this size at every paper size. */
  tileMm: { width: number; height: number };
  showDescriptions?: boolean;
  qr?: 'venue' | 'per_table' | 'none';
}

export interface PdfTemplate {
  format: PhysicalMenuFormat;
  layout: PdfTemplateLayout;
  /** Sizes offered by the template; the first one is the reference size for `layout.capacity`. */
  sizes?: readonly PhysicalMenuSize[];
  code?: string;
  name?: string;
}

export interface SlotSpec {
  priceFormat: PriceSlotFormat;
  /** Dinar digits (1–3), from `computeSlotWidth`. */
  slotWidth: number;
  /** Reserve room for the small printed slot number. Default true. */
  showSlotNumbers?: boolean;
}

export const DEFAULT_SLOT_SPEC: Required<SlotSpec> = {
  priceFormat: 'full',
  slotWidth: 2,
  showSlotNumbers: true,
};

/** Height of a section title, in item rows. */
export const SECTION_UNITS = 1.3;

/** Everything is in millimetres. One "panel" is one printed face (a tent card has two). */
export interface MenuGeometry {
  trim: SizeMm;
  panel: SizeMm;
  panels: 1 | 2;
  margin: number;
  gap: number;
  headerHeight: number;
  footerHeight: number;
  qrSize: number;
  bodyTop: number;
  bodyHeight: number;
  columns: number;
  columnGap: number;
  columnWidth: number;
  tile: SizeMm;
  /** Space between two neighbouring tile frames. */
  tileGap: number;
  commaWidth: number;
  suffixWidth: number;
  indexWidth: number;
  /** Width of the tile frames + comma only. */
  tilesWidth: number;
  /** Full slot: number + frames + comma + currency suffix. */
  slotWidth: number;
  tilesPerSlot: number;
  minRowHeight: number;
  maxRowHeight: number;
  /** Row units one column can hold at the minimum row height. */
  capacityUnits: number;
  /** False when even a single column cannot hold a slot next to a readable name. */
  slotFits: boolean;
}

export interface GeometryInput {
  template: PdfTemplate;
  size: SizeInput;
  slot?: SlotSpec;
  /** Whether a QR footer is drawn. Default: `template.layout.qr !== 'none'`. */
  hasQr?: boolean;
}

function referenceSize(template: PdfTemplate): Exclude<PhysicalMenuSize, 'custom'> {
  for (const s of template.sizes ?? []) {
    if (s !== 'custom') return s;
  }
  switch (template.format) {
    case 'wall_board':
      return 'A2';
    case 'table_stand':
      return 'A5';
    case 'tent_card':
      return 'A5';
    case 'sticker':
      return 'A6';
  }
}

/** Trim size in mm for a template + size (orientation from the layout; `custom` falls back to the reference size). */
export function templateSizeMm(template: PdfTemplate, size: SizeInput): SizeMm {
  return resolveSizeMm(size, template.layout.orientation ?? 'portrait', referenceSize(template));
}

/** Physical tile size (mm) for a template. Constant across paper sizes: one tile product per template. */
export function resolveTileMm(template: PdfTemplate): SizeMm {
  const { width, height } = template.layout.tileMm;
  if (!(width > 0) || !(height > 0)) throw new RangeError('tileMm must be positive');
  return { width, height };
}

export function computeGeometry(input: GeometryInput): MenuGeometry {
  const { template } = input;
  const slot = { ...DEFAULT_SLOT_SPEC, ...input.slot };
  const trim = templateSizeMm(template, input.size);
  const panels: 1 | 2 = template.format === 'tent_card' ? 2 : 1;
  const panel: SizeMm = { width: trim.width, height: trim.height / panels };
  const tile = resolveTileMm(template);
  const hasQr = input.hasQr ?? (template.layout.qr ?? 'venue') !== 'none';

  const shortSide = Math.min(panel.width, panel.height);
  const margin = clamp(shortSide * 0.05, 5, 30);
  const gap = margin * 0.6;
  const headerHeight = clamp(panel.height * 0.12, 11, 95);
  const qrSize = hasQr ? clamp(shortSide * 0.17, 16, 85) : 0;
  const footerHeight = qrSize;
  const bodyTop = margin + headerHeight + gap;
  const bodyHeight = Math.max(
    0,
    panel.height - bodyTop - margin - (footerHeight > 0 ? footerHeight + gap : 0),
  );

  const tilesPerSlot = slotTileCount(slot.priceFormat, slot.slotWidth);
  const tileGap = Math.max(0.6, tile.width * 0.07);
  const commaWidth = Math.max(1.6, tile.width * 0.42);
  const suffixFont = tile.height * 0.4;
  const suffixWidth = suffixFont * 1.9;
  const indexWidth = slot.showSlotNumbers ? Math.max(2.8, tile.height * 0.26) : 0;
  // n tiles, n-2 plain gaps, and the comma (with half a gap on each side) between dinars and millimes.
  const tilesWidth =
    tilesPerSlot * tile.width + Math.max(0, tilesPerSlot - 2) * tileGap + commaWidth + tileGap;
  const slotWidth = indexWidth + tilesWidth + tileGap + suffixWidth;

  const inner = panel.width - 2 * margin;
  const columnGap = clamp(panel.width * 0.035, 4, 24);
  const minText = clamp(slotWidth * 0.6, 16, 60);
  let columns = Math.max(1, Math.floor(template.layout.columns));
  let columnWidth = (inner - (columns - 1) * columnGap) / columns;
  while (columns > 1 && columnWidth < slotWidth + minText) {
    columns -= 1;
    columnWidth = (inner - (columns - 1) * columnGap) / columns;
  }
  const slotFits = columnWidth >= slotWidth + 10;

  const minRowHeight = tile.height + Math.max(1.5, tile.height * 0.18);
  const maxRowHeight = tile.height * 1.9 + 2;
  const capacityUnits = bodyHeight / minRowHeight;

  return {
    trim,
    panel,
    panels,
    margin,
    gap,
    headerHeight,
    footerHeight,
    qrSize,
    bodyTop,
    bodyHeight,
    columns,
    columnGap,
    columnWidth,
    tile,
    tileGap,
    commaWidth,
    suffixWidth,
    indexWidth,
    tilesWidth,
    slotWidth,
    tilesPerSlot,
    minRowHeight,
    maxRowHeight,
    capacityUnits,
    slotFits,
  };
}

// ── Column packing ───────────────────────────────────────────────────────────

export interface LayoutBlock {
  kind: 'section' | 'item';
  /** Height in row units. */
  units: number;
  sectionIndex: number;
  /** Index of the item in its section (`item` blocks only). */
  itemIndex: number;
}

/** A section title is never left alone at the bottom of a column: it needs its first item below it. */
function needed(blocks: readonly LayoutBlock[], i: number): number {
  const block = blocks[i];
  if (!block) return 0;
  const next = blocks[i + 1];
  if (block.kind === 'section' && next && next.kind === 'item') return block.units + next.units;
  return block.units;
}

const EPSILON = 1e-6;

export function packColumns(blocks: readonly LayoutBlock[], limit: number): LayoutBlock[][] {
  const columns: LayoutBlock[][] = [];
  let current: LayoutBlock[] = [];
  let used = 0;
  blocks.forEach((block, i) => {
    if (used > 0 && used + needed(blocks, i) > limit + EPSILON) {
      columns.push(current);
      current = [];
      used = 0;
    }
    current.push(block);
    used += block.units;
  });
  if (current.length > 0) columns.push(current);
  return columns;
}

export function columnUnits(column: readonly LayoutBlock[]): number {
  return column.reduce((sum, b) => sum + b.units, 0);
}

export interface ColumnPlan {
  /** `sheets[s][c]` = blocks of column `c` on sheet `s`. */
  sheets: LayoutBlock[][][];
  /** Units of the fullest column. */
  maxUnits: number;
  /** True when everything fits on one sheet at the minimum row height. */
  fits: boolean;
}

/** Spreads the blocks over `columns` balanced columns; overflows onto extra sheets when needed. */
export function planColumns(
  blocks: readonly LayoutBlock[],
  columns: number,
  capacityUnits: number,
): ColumnPlan {
  if (blocks.length === 0) return { sheets: [[]], maxUnits: 0, fits: true };
  const total = columnUnits(blocks);
  let largest = 0;
  blocks.forEach((_, i) => {
    largest = Math.max(largest, needed(blocks, i));
  });
  const cap = Math.max(capacityUnits, largest);
  let limit = Math.min(cap, Math.max(total / columns, largest));
  let packed = packColumns(blocks, limit);
  while (packed.length > columns && limit < cap - EPSILON) {
    limit = Math.min(cap, limit + 0.25);
    packed = packColumns(blocks, limit);
  }
  const sheets: LayoutBlock[][][] = [];
  for (let i = 0; i < packed.length; i += columns) sheets.push(packed.slice(i, i + columns));
  const maxUnits = packed.reduce((m, col) => Math.max(m, columnUnits(col)), 0);
  return {
    sheets,
    maxUnits,
    fits: packed.length <= columns && maxUnits <= capacityUnits + EPSILON,
  };
}

/** Blocks for sections given as "price rows per item" (an item with 2 variants = `[2]`). */
export function buildBlocks(sections: readonly (readonly number[])[]): LayoutBlock[] {
  const blocks: LayoutBlock[] = [];
  sections.forEach((items, sectionIndex) => {
    if (items.length === 0) return;
    blocks.push({ kind: 'section', units: SECTION_UNITS, sectionIndex, itemIndex: -1 });
    items.forEach((rows, itemIndex) => {
      blocks.push({ kind: 'item', units: Math.max(1, rows), sectionIndex, itemIndex });
    });
  });
  return blocks;
}

// ── Fit / capacity ───────────────────────────────────────────────────────────

export interface FitResult {
  fits: boolean;
  /** Max number of price rows that fit with this many sections. */
  capacity: number;
}

export interface FitOptions extends SlotSpec {
  /** Whether the QR footer is drawn (default: from the template layout). */
  hasQr?: boolean;
}

function evenSections(itemCount: number, sectionCount: number): number[][] {
  if (sectionCount <= 0) return [];
  const sections: number[][] = [];
  const base = Math.floor(itemCount / sectionCount);
  let extra = itemCount % sectionCount;
  for (let i = 0; i < sectionCount; i += 1) {
    const n = base + (extra > 0 ? 1 : 0);
    if (extra > 0) extra -= 1;
    sections.push(Array.from({ length: n }, () => 1));
  }
  return sections;
}

function packsOnOneSheet(geometry: MenuGeometry, itemCount: number, sectionCount: number): boolean {
  let blocks: LayoutBlock[];
  if (sectionCount <= 0) {
    blocks = Array.from({ length: itemCount }, (_, itemIndex) => ({
      kind: 'item' as const,
      units: 1,
      sectionIndex: 0,
      itemIndex,
    }));
  } else {
    // More sections than items cannot happen on a real menu; clamp so every section has an item.
    blocks = buildBlocks(evenSections(itemCount, Math.min(sectionCount, Math.max(1, itemCount))));
  }
  return planColumns(blocks, geometry.columns, geometry.capacityUnits).fits;
}

function area(size: SizeMm): number {
  return size.width * size.height;
}

/**
 * "Fits / too many items" indicator for the order flow.
 *
 * `itemCount` = number of **price rows** (an item with variants counts once per variant);
 * `sectionCount` = number of section titles. The capacity is the smaller of
 * (a) what geometrically fits (true tile size, columns, header and QR footer) and
 * (b) the template's `layout.capacity`, scaled by area when `size` differs from the reference size.
 */
export function fitsTemplate(
  template: PdfTemplate,
  size: SizeInput,
  itemCount: number,
  sectionCount: number,
  options: FitOptions = DEFAULT_SLOT_SPEC,
): FitResult {
  const items = Math.max(0, Math.floor(itemCount));
  const sections = Math.max(0, Math.floor(sectionCount));
  const geometry = computeGeometry({ template, size, slot: options, hasQr: options.hasQr });
  if (!geometry.slotFits) return { fits: items === 0, capacity: 0 };

  const trim = geometry.trim;
  const reference = PAPER_SIZES_MM[referenceSize(template)];
  const ratio = typeof size === 'string' && size === 'custom' ? 1 : area(trim) / area(reference);
  const declared = Math.max(0, Math.floor(template.layout.capacity * ratio + 1e-9));

  let lo = 0;
  let hi = Math.min(declared, 5000);
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (packsOnOneSheet(geometry, mid, sections)) lo = mid;
    else hi = mid - 1;
  }
  return { fits: items <= lo, capacity: lo };
}
