import {
  PRINT_BLEED_MM,
  partnerSpecSchema,
  slotTileCount,
  type DigitKit,
  type PartnerSpec,
  type PhysicalMenuMaterial,
  type ShippingAddress,
} from '@ordery/shared';
import { resolveTileMm, templateSizeMm, type PdfTemplate } from './layout';
import { sizeLabel, type SizeInput } from './units';

export interface PartnerSpecInput {
  orderId: string;
  venueName: string;
  /** Needs `code` (falls back to the format) for the spec's `template` field. */
  template: PdfTemplate;
  size: SizeInput;
  material: PhysicalMenuMaterial;
  quantity: number;
  /** Digit kit of the order (`computeDigitKit(prices, format, spare, { copies: quantity })`). */
  digitKit: DigitKit;
  shippingAddress?: ShippingAddress | null;
  /** File names inside the partner ZIP. Defaults: `menu.pdf`, `tiles.pdf`. */
  files?: { menuPdf?: string; tileSheetPdf?: string };
  /** Default 3 mm. */
  bleedMm?: number;
}

/**
 * JSON spec for the print partner (goes in the export ZIP next to the PDFs). The result is validated
 * against `partnerSpecSchema` from `@ordery/shared`. `tileCounts` = tiles to produce (needed + spares).
 */
export function buildPartnerSpec(input: PartnerSpecInput): PartnerSpec {
  if (!Number.isInteger(input.quantity) || input.quantity < 1)
    throw new RangeError('quantity must be a positive integer');
  const trim = templateSizeMm(input.template, input.size);
  const tile = resolveTileMm(input.template);
  const { digitKit } = input;
  return partnerSpecSchema.parse({
    orderId: input.orderId,
    venueName: input.venueName,
    template: input.template.code ?? input.template.format,
    format: input.template.format,
    size: sizeLabel(input.size),
    sizeMm: { width: trim.width, height: trim.height },
    bleedMm: input.bleedMm ?? PRINT_BLEED_MM,
    material: input.material,
    quantity: input.quantity,
    priceFormat: digitKit.format,
    slotWidth: digitKit.width,
    slotCount: digitKit.slotCount,
    tileMm: { width: tile.width, height: tile.height },
    tileCounts: digitKit.total,
    shippingAddress: input.shippingAddress ?? null,
    files: {
      menuPdf: input.files?.menuPdf ?? 'menu.pdf',
      tileSheetPdf: input.files?.tileSheetPdf ?? 'tiles.pdf',
    },
  });
}

/** Tiles in one slot for a digit kit (dinars + millimes digits; the comma is printed). */
export function tilesPerSlot(digitKit: Pick<DigitKit, 'format' | 'width'>): number {
  return slotTileCount(digitKit.format, digitKit.width);
}
