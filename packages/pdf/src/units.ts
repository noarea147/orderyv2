import { PAPER_SIZES_MM, PRINT_BLEED_MM, type PhysicalMenuSize } from '@ordery/shared';

/** PDF points per millimetre (1 pt = 1/72 in). */
export const PT_PER_MM = 72 / 25.4;

/** Millimetres → PDF points. */
export function mm(value: number): number {
  return value * PT_PER_MM;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export interface SizeMm {
  width: number;
  height: number;
}

/** A named paper size, or explicit trim dimensions in millimetres (used for `custom`). */
export type SizeInput = PhysicalMenuSize | { widthMm: number; heightMm: number };

export type Orientation = 'portrait' | 'landscape';

const MIN_SIDE_MM = 40;
const MAX_SIDE_MM = 2000;

/**
 * Resolves a size to trim dimensions in millimetres, oriented as requested.
 * `'custom'` without dimensions falls back to `fallback` (default A2).
 */
export function resolveSizeMm(
  size: SizeInput,
  orientation: Orientation = 'portrait',
  fallback: Exclude<PhysicalMenuSize, 'custom'> = 'A2',
): SizeMm {
  let base: SizeMm;
  if (typeof size === 'string') {
    base = size === 'custom' ? PAPER_SIZES_MM[fallback] : PAPER_SIZES_MM[size];
  } else {
    if (
      !Number.isFinite(size.widthMm) ||
      !Number.isFinite(size.heightMm) ||
      size.widthMm < MIN_SIDE_MM ||
      size.heightMm < MIN_SIDE_MM ||
      size.widthMm > MAX_SIDE_MM ||
      size.heightMm > MAX_SIDE_MM
    ) {
      throw new RangeError(
        `custom size must be between ${MIN_SIDE_MM} and ${MAX_SIDE_MM} mm on each side`,
      );
    }
    base = { width: size.widthMm, height: size.heightMm };
  }
  const short = Math.min(base.width, base.height);
  const long = Math.max(base.width, base.height);
  return orientation === 'landscape'
    ? { width: long, height: short }
    : { width: short, height: long };
}

/** Label used in file names and the partner spec: `"A2"` or `"600x900mm"`. */
export function sizeLabel(size: SizeInput): string {
  if (typeof size === 'string') return size;
  return `${Math.round(size.widthMm)}x${Math.round(size.heightMm)}mm`;
}

/** Width of the area reserved for crop marks outside the bleed. */
export const MARK_AREA_MM = 7;
/** Length of one crop mark. */
export const MARK_LENGTH_MM = 5;

export interface PrintBox {
  /** Trim (finished) size in mm. */
  trim: SizeMm;
  bleedMm: number;
  /** Distance from the media edge to the trim edge in mm (bleed + crop mark area). */
  slugMm: number;
  /** Media (PDF page) size in points. */
  pageWidthPt: number;
  pageHeightPt: number;
}

export interface PrintBoxOptions {
  /** Default {@link PRINT_BLEED_MM} (3 mm). */
  bleedMm?: number;
  /** Draw crop marks (adds a 7 mm mark area around the bleed). Default true. */
  cropMarks?: boolean;
}

export function printBox(trim: SizeMm, options: PrintBoxOptions = {}): PrintBox {
  const bleedMm = options.bleedMm ?? PRINT_BLEED_MM;
  const slugMm = bleedMm + (options.cropMarks === false ? 0 : MARK_AREA_MM);
  return {
    trim,
    bleedMm,
    slugMm,
    pageWidthPt: mm(trim.width + 2 * slugMm),
    pageHeightPt: mm(trim.height + 2 * slugMm),
  };
}
