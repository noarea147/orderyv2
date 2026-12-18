import { describe, expect, it } from 'vitest';
import {
  computeDigitKit,
  emptyTileCounts,
  partnerSpecSchema,
  priceToTiles,
  totalTiles,
} from '@ordery/shared';
import {
  PdfLayoutError,
  buildPartnerSpec,
  measureMenuLayout,
  renderInvoicePdf,
  renderPhysicalMenuPdf,
  renderSwapGuidePdf,
  renderTableQrSheetPdf,
  renderTileSheetPdf,
  resolveTileMm,
  swapGuidePlan,
  tableQrSheetLayout,
  tileSheetLayout,
} from '../src/index';
import {
  DIGIT_KIT,
  PRICES,
  SECTIONS,
  SLOT_WIDTH,
  TABLES,
  TEMPLATES,
  invoiceInput,
  manySections,
  menuInput,
  swapGuideInput,
} from './fixtures';

/** Number of page objects in a PDF produced by pdfkit (`/Type /Page`, not `/Pages`). */
function pageCount(pdf: Buffer): number {
  return (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;
}

/** Media box of every page, in points. */
function mediaBoxes(pdf: Buffer): { width: number; height: number }[] {
  return [...pdf.toString('latin1').matchAll(/\/MediaBox \[([^\]]+)\]/g)].map((m) => {
    const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = (m[1] ?? '').trim().split(/\s+/).map(Number);
    return { width: x1 - x0, height: y1 - y0 };
  });
}

function expectPdf(pdf: Buffer, minBytes = 3000): void {
  expect(Buffer.isBuffer(pdf)).toBe(true);
  expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  expect(pdf.subarray(-32).toString('latin1')).toContain('%%EOF');
  expect(pdf.length).toBeGreaterThan(minBytes);
}

const MM = 72 / 25.4;

describe('renderPhysicalMenuPdf', () => {
  it('renders a one-page A2 wall board with 3 mm bleed and crop marks', async () => {
    const input = menuInput();
    const pdf = await renderPhysicalMenuPdf(input);
    expectPdf(pdf, 8000);
    expect(pageCount(pdf)).toBe(1);
    // trim 420 × 594 mm + 2 × (3 mm bleed + 7 mm mark area)
    const [box] = mediaBoxes(pdf);
    expect(box?.width).toBeCloseTo((420 + 20) * MM, 0);
    expect(box?.height).toBeCloseTo((594 + 20) * MM, 0);
    const info = measureMenuLayout(input);
    expect(info).toMatchObject({ fits: true, sheets: 1, pages: 1, slotCount: PRICES.length });
    expect(info.columns).toBe(2);
  });

  it('has no mark area when crop marks are off', async () => {
    const pdf = await renderPhysicalMenuPdf(menuInput({ cropMarks: false }));
    const [box] = mediaBoxes(pdf);
    expect(box?.width).toBeCloseTo((420 + 6) * MM, 0);
    expect(pageCount(pdf)).toBe(1);
  });

  it('renders Arabic (RTL) without throwing', async () => {
    for (const fontPair of ['cairo_inter', 'tajawal_inter', 'amiri_playfair'] as const) {
      const pdf = await renderPhysicalMenuPdf(menuInput({ language: 'ar', fontPair }));
      expectPdf(pdf, 8000);
      expect(pageCount(pdf)).toBe(1);
    }
  });

  it('renders bilingual FR + AR, light and dark', async () => {
    const light = await renderPhysicalMenuPdf(menuInput({ language: 'fr_ar' }));
    const dark = await renderPhysicalMenuPdf(
      menuInput({ language: 'fr_ar', themeMode: 'dark', fontPair: 'amiri_playfair' }),
    );
    expectPdf(light, 8000);
    expectPdf(dark, 8000);
    expect(pageCount(light)).toBe(1);
    // Two languages embed more glyphs than one.
    const fr = await renderPhysicalMenuPdf(menuInput());
    expect(light.length).toBeGreaterThan(fr.length);
  });

  it('renders custom and A1 boards at their own size', async () => {
    const custom = await renderPhysicalMenuPdf(
      menuInput({ size: { widthMm: 600, heightMm: 900 } }),
    );
    const [box] = mediaBoxes(custom);
    expect(box?.width).toBeCloseTo(620 * MM, 0);
    expect(box?.height).toBeCloseTo(920 * MM, 0);
    const a1 = await renderPhysicalMenuPdf(menuInput({ size: 'A1' }));
    expect(mediaBoxes(a1)[0]?.height).toBeCloseTo((841 + 20) * MM, 0);
  });

  it('makes one numbered page per table for table stands', async () => {
    const input = menuInput({
      template: TEMPLATES.table_stand,
      size: 'A5',
      sections: SECTIONS.slice(0, 2),
      qr: { mode: 'per_table', tables: TABLES.slice(0, 4) },
    });
    expect(measureMenuLayout(input)).toMatchObject({ fits: true, sheets: 1, pages: 4 });
    const pdf = await renderPhysicalMenuPdf(input);
    expectPdf(pdf);
    expect(pageCount(pdf)).toBe(4);
    expect(mediaBoxes(pdf)[0]?.width).toBeCloseTo((148 + 20) * MM, 0);
  });

  it('renders tent cards (two faces on one sheet) and stickers in the short format', async () => {
    const tent = await renderPhysicalMenuPdf(
      menuInput({ template: TEMPLATES.tent_card, size: 'A5', sections: SECTIONS.slice(0, 1) }),
    );
    expectPdf(tent);
    expect(pageCount(tent)).toBe(1);
    const sticker = await renderPhysicalMenuPdf(
      menuInput({
        template: TEMPLATES.sticker,
        size: 'A6',
        priceFormat: 'short',
        sections: SECTIONS.slice(1, 2),
        qr: { mode: 'none' },
        logoPlacement: 'none',
      }),
    );
    expectPdf(sticker);
    expect(pageCount(sticker)).toBe(1);
  });

  it('draws a logo in both placements', async () => {
    // 1×1 PNG
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    );
    for (const logoPlacement of ['top_center', 'top_left'] as const) {
      const pdf = await renderPhysicalMenuPdf(
        menuInput({
          venue: { name: 'Café El Marsa', logo: { data: png, format: 'png' } },
          logoPlacement,
        }),
      );
      expectPdf(pdf);
      expect(pageCount(pdf)).toBe(1);
    }
  });

  it('paginates content that does not fit, or throws with overflow: "error"', async () => {
    const input = menuInput({
      template: TEMPLATES.table_stand,
      size: 'A5',
      sections: manySections(4, 12),
      qr: { mode: 'none' },
    });
    const info = measureMenuLayout(input);
    expect(info.fits).toBe(false);
    expect(info.sheets).toBeGreaterThan(1);
    const pdf = await renderPhysicalMenuPdf(input);
    expect(pageCount(pdf)).toBe(info.sheets);
    await expect(renderPhysicalMenuPdf({ ...input, overflow: 'error' })).rejects.toBeInstanceOf(
      PdfLayoutError,
    );
    await expect(renderPhysicalMenuPdf({ ...input, overflow: 'error' })).rejects.toMatchObject({
      code: 'CONTENT_OVERFLOW',
    });
  });

  it('skips empty sections and still renders an empty menu', async () => {
    const pdf = await renderPhysicalMenuPdf(
      menuInput({ sections: [{ name: { fr: 'Vide' }, items: [] }] }),
    );
    expectPdf(pdf, 1500);
    expect(pageCount(pdf)).toBe(1);
  });

  it('falls back to another language when a translation is missing', async () => {
    const pdf = await renderPhysicalMenuPdf(
      menuInput({
        language: 'fr_ar',
        sections: [
          { name: { fr: 'Cafés' }, items: [{ name: { fr: 'Express' } }, { name: { ar: 'شاي' } }] },
        ],
      }),
    );
    expectPdf(pdf);
  });
});

describe('renderTileSheetPdf', () => {
  const tileMm = resolveTileMm(TEMPLATES.wall_board);

  it('lays out the whole digit kit at true size', async () => {
    const layout = tileSheetLayout({ tileMm, counts: DIGIT_KIT.total });
    // A4: (210 - 24) / 14 = 13 columns, (297 - 24 - 7) / 21 = 12 rows
    expect(layout).toMatchObject({ columns: 13, rows: 12, perPage: 156 });
    expect(layout.totalTiles).toBe(totalTiles(DIGIT_KIT.total));
    const pdf = await renderTileSheetPdf({ tileMm, counts: DIGIT_KIT.total, venueName: 'Café' });
    expectPdf(pdf);
    expect(pageCount(pdf)).toBe(layout.pages);
    expect(mediaBoxes(pdf)[0]?.width).toBeCloseTo(210 * MM, 0);
  });

  it('uses as many sheets as the tile count needs', async () => {
    const kit = computeDigitKit(PRICES, 'full', 3, { copies: 12 });
    const layout = tileSheetLayout({ tileMm, counts: kit.total });
    expect(layout.pages).toBe(Math.ceil(totalTiles(kit.total) / layout.perPage));
    expect(layout.pages).toBeGreaterThan(1);
    const pdf = await renderTileSheetPdf({ tileMm, counts: kit.total });
    expect(pageCount(pdf)).toBe(layout.pages);
  });

  it('renders blanks only, an empty kit, and bigger press sheets', async () => {
    const blanks = { ...emptyTileCounts(), _: 5 };
    expect(pageCount(await renderTileSheetPdf({ tileMm, counts: blanks }))).toBe(1);
    expect(pageCount(await renderTileSheetPdf({ tileMm, counts: emptyTileCounts() }))).toBe(1);
    const a3 = await renderTileSheetPdf({ tileMm, counts: DIGIT_KIT.total, sheetSize: 'A3' });
    expect(mediaBoxes(a3)[0]?.width).toBeCloseTo(297 * MM, 0);
  });

  it('rejects a tile bigger than the sheet', async () => {
    expect(() =>
      tileSheetLayout({
        tileMm: { width: 80, height: 120 },
        counts: DIGIT_KIT.total,
        sheetSize: 'A6',
      }),
    ).toThrow(RangeError);
    await expect(
      renderTileSheetPdf({ tileMm: { width: 0, height: 10 }, counts: DIGIT_KIT.total }),
    ).rejects.toThrow(RangeError);
  });
});

describe('renderSwapGuidePdf', () => {
  it('renders a one-page guide in the three locales', async () => {
    for (const locale of ['fr', 'ar', 'en'] as const) {
      const pdf = await renderSwapGuidePdf(swapGuideInput({ locale }));
      expectPdf(pdf);
      expect(pageCount(pdf)).toBe(1);
      expect(mediaBoxes(pdf)[0]?.width).toBeCloseTo(210 * MM, 0);
    }
  });

  it('uses the shared Swap Guide plan', () => {
    const plan = swapGuidePlan(swapGuideInput());
    expect(plan.outOfSyncCount).toBe(3);
    expect(plan.errorCount).toBe(0);
    const first = plan.slots[0];
    expect(first?.ok && first.diff.newTiles).toBe('_3,000');
    expect(first?.ok && first.diff.swaps.map((s) => s.position)).toEqual([2, 4]);
  });

  it('stays on one page with 25 changed slots and shows "reprint needed" rows', async () => {
    const slots = Array.from({ length: 25 }, (_, i) => ({
      slotIndex: i + 1,
      itemName: `Article ${i + 1}`,
      currentTiles: priceToTiles(4500, 'full', 1),
      // the last one overflows the 1-digit slot
      newMillimes: i === 24 ? 10000 : 5000,
    }));
    const input = swapGuideInput({ slots, slotWidth: 1, spareInventory: emptyTileCounts() });
    const plan = swapGuidePlan(input);
    expect(plan.errorCount).toBe(1);
    expect(plan.needsRefill).toBe(true);
    const pdf = await renderSwapGuidePdf(input);
    expectPdf(pdf);
    expect(pageCount(pdf)).toBe(1);
  });

  it('renders the "nothing to swap" state', async () => {
    const input = swapGuideInput();
    const pdf = await renderSwapGuidePdf({
      ...input,
      slots: input.slots.map((s, i) => ({ ...s, newMillimes: PRICES[i] ?? s.newMillimes })),
    });
    expectPdf(pdf, 1500);
    expect(pageCount(pdf)).toBe(1);
  });
});

describe('renderTableQrSheetPdf', () => {
  it('puts 12 cards on each A4 page', async () => {
    const layout = tableQrSheetLayout({ tables: TABLES });
    expect(layout).toMatchObject({ columns: 3, rows: 4, perPage: 12, cards: 14, pages: 2 });
    const pdf = await renderTableQrSheetPdf({ venue: { name: 'Café El Marsa' }, tables: TABLES });
    expectPdf(pdf);
    expect(pageCount(pdf)).toBe(2);
    const [box] = mediaBoxes(pdf);
    expect(box?.width).toBeCloseTo(210 * MM, 0);
    expect(box?.height).toBeCloseTo(297 * MM, 0);
  });

  it('adds the general venue QR card and honours a custom grid', async () => {
    const input = {
      venue: { name: 'مقهى المرسى' },
      tables: TABLES.slice(0, 4),
      venueQr: { url: 'https://ordery.app/v/cafe-el-marsa' },
      locale: 'ar' as const,
      columns: 2,
      rows: 2,
    };
    expect(tableQrSheetLayout(input)).toMatchObject({ perPage: 4, cards: 5, pages: 2 });
    const pdf = await renderTableQrSheetPdf(input);
    expectPdf(pdf);
    expect(pageCount(pdf)).toBe(2);
  });

  it('renders a sheet with no tables', async () => {
    const pdf = await renderTableQrSheetPdf({ venue: { name: 'Café' }, tables: [] });
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(pageCount(pdf)).toBe(1);
  });
});

describe('buildPartnerSpec', () => {
  it('builds a spec that satisfies the shared schema', () => {
    const kit = computeDigitKit(PRICES, 'full', 3, { copies: 2 });
    const spec = buildPartnerSpec({
      orderId: 'ord_123',
      venueName: 'Café El Marsa',
      template: TEMPLATES.wall_board,
      size: 'A2',
      material: 'pvc_forex',
      quantity: 2,
      digitKit: kit,
    });
    expect(partnerSpecSchema.safeParse(spec).success).toBe(true);
    expect(spec).toMatchObject({
      template: 'wall_classic',
      format: 'wall_board',
      size: 'A2',
      sizeMm: { width: 420, height: 594 },
      bleedMm: 3,
      quantity: 2,
      priceFormat: 'full',
      slotWidth: SLOT_WIDTH,
      slotCount: PRICES.length * 2,
      tileMm: { width: 14, height: 21 },
      shippingAddress: null,
      files: { menuPdf: 'menu.pdf', tileSheetPdf: 'tiles.pdf' },
    });
    expect(spec.tileCounts).toEqual(kit.total);
  });

  it('describes custom sizes and rejects a bad quantity', () => {
    const spec = buildPartnerSpec({
      orderId: 'ord_124',
      venueName: 'Café',
      template: TEMPLATES.wall_board,
      size: { widthMm: 900, heightMm: 600 },
      material: 'acrylic',
      quantity: 1,
      digitKit: DIGIT_KIT,
      files: { menuPdf: 'a.pdf' },
    });
    // The template is portrait, so the board is oriented 600 × 900.
    expect(spec.size).toBe('900x600mm');
    expect(spec.sizeMm).toEqual({ width: 600, height: 900 });
    expect(spec.files).toEqual({ menuPdf: 'a.pdf', tileSheetPdf: 'tiles.pdf' });
    expect(() =>
      buildPartnerSpec({
        orderId: 'ord_125',
        venueName: 'Café',
        template: TEMPLATES.wall_board,
        size: 'A2',
        material: 'acrylic',
        quantity: 0,
        digitKit: DIGIT_KIT,
      }),
    ).toThrow(RangeError);
  });
});

describe('renderInvoicePdf', () => {
  it('renders one A4 page in every language, with or without a refund', async () => {
    for (const locale of ['fr', 'ar', 'en'] as const) {
      for (const refundedMillimes of [0, 4500]) {
        const pdf = await renderInvoicePdf(invoiceInput({ locale, refundedMillimes }));
        expectPdf(pdf);
        expect(pageCount(pdf)).toBe(1);
        expect(mediaBoxes(pdf)[0]?.width).toBeCloseTo(210 * MM, 0);
        expect(mediaBoxes(pdf)[0]?.height).toBeCloseTo(297 * MM, 0);
      }
    }
  });
});
