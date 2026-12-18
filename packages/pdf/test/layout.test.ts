import { describe, expect, it } from 'vitest';
import {
  computeGeometry,
  fitsTemplate,
  measureMenuLayout,
  mm,
  printBox,
  qrMatrix,
  qrSvg,
  resolveSizeMm,
  resolveTheme,
  sizeLabel,
  type PdfTemplate,
} from '../src/index';
import { buildBlocks, packColumns, planColumns } from '../src/layout';
import { contrastRatio } from '../src/theme';
import { TEMPLATES, manySections, menuInput } from './fixtures';

describe('fitsTemplate', () => {
  const wall = TEMPLATES.wall_board;

  it('fits a small menu and reports the capacity', () => {
    const res = fitsTemplate(wall, 'A2', 13, 3);
    expect(res.fits).toBe(true);
    expect(res.capacity).toBeGreaterThanOrEqual(13);
    expect(res.capacity).toBeLessThanOrEqual(wall.layout.capacity);
  });

  it('is exact at the boundary', () => {
    const { capacity } = fitsTemplate(wall, 'A2', 0, 3);
    expect(fitsTemplate(wall, 'A2', capacity, 3).fits).toBe(true);
    expect(fitsTemplate(wall, 'A2', capacity + 1, 3).fits).toBe(false);
  });

  it('accepts an empty menu and normalises odd counts', () => {
    expect(fitsTemplate(wall, 'A2', 0, 0).fits).toBe(true);
    expect(fitsTemplate(wall, 'A2', -5, -1).fits).toBe(true);
    expect(fitsTemplate(wall, 'A2', 3.9, 1.2)).toEqual(fitsTemplate(wall, 'A2', 3, 1));
    // more sections than items: still a sane answer
    expect(fitsTemplate(wall, 'A2', 2, 10).capacity).toBeGreaterThan(0);
  });

  it('loses capacity as sections are added', () => {
    const geometric: PdfTemplate = { ...wall, layout: { ...wall.layout, capacity: 400 } };
    const few = fitsTemplate(geometric, 'A2', 0, 1).capacity;
    const many = fitsTemplate(geometric, 'A2', 0, 8).capacity;
    expect(many).toBeLessThan(few);
    expect(fitsTemplate(geometric, 'A2', 0, 0).capacity).toBeGreaterThanOrEqual(few);
  });

  it('never exceeds the declared capacity, scaled by area for other sizes', () => {
    const a2 = fitsTemplate(wall, 'A2', 0, 2).capacity;
    const a1 = fitsTemplate(wall, 'A1', 0, 2).capacity;
    expect(a2).toBeLessThanOrEqual(40);
    expect(a1).toBeGreaterThan(a2);
    expect(a1).toBeLessThanOrEqual(80); // A1 = 2 × A2
    const custom = fitsTemplate(wall, { widthMm: 420, heightMm: 594 }, 0, 2).capacity;
    expect(custom).toBe(a2);
    // 'custom' without dimensions = the reference size
    expect(fitsTemplate(wall, 'custom', 0, 2).capacity).toBe(a2);
  });

  it('is limited by geometry when the declared capacity is too optimistic', () => {
    const optimistic: PdfTemplate = {
      ...TEMPLATES.table_stand,
      layout: { ...TEMPLATES.table_stand.layout, capacity: 400 },
    };
    const res = fitsTemplate(optimistic, 'A5', 100, 4);
    expect(res.fits).toBe(false);
    expect(res.capacity).toBeLessThan(30);
    expect(res.capacity).toBeGreaterThan(5);
  });

  it('holds more rows without the QR footer and fewer with wider slots', () => {
    const t: PdfTemplate = {
      ...TEMPLATES.table_stand,
      layout: { ...TEMPLATES.table_stand.layout, capacity: 400 },
    };
    const withQr = fitsTemplate(t, 'A5', 0, 2).capacity;
    const noQr = fitsTemplate(t, 'A5', 0, 2, {
      priceFormat: 'full',
      slotWidth: 2,
      hasQr: false,
    }).capacity;
    expect(noQr).toBeGreaterThan(withQr);
  });

  it('reports capacity 0 when a slot cannot fit on the sheet at all', () => {
    const huge: PdfTemplate = {
      format: 'sticker',
      sizes: ['A6'],
      layout: { columns: 1, capacity: 10, tileMm: { width: 30, height: 45 } },
    };
    expect(fitsTemplate(huge, 'A6', 1, 1)).toEqual({ fits: false, capacity: 0 });
    expect(fitsTemplate(huge, 'A6', 0, 0)).toEqual({ fits: true, capacity: 0 });
  });

  it('agrees with the real layout for evenly filled sections', () => {
    const template: PdfTemplate = { ...wall, layout: { ...wall.layout, capacity: 400 } };
    const sections = 4;
    const { capacity } = fitsTemplate(template, 'A2', 0, sections);
    const perSection = Math.floor(capacity / sections);
    const fits = measureMenuLayout(
      menuInput({ template, sections: manySections(sections, perSection) }),
    );
    expect(fits.fits).toBe(true);
    expect(fits.sheets).toBe(1);
    const over = measureMenuLayout(
      menuInput({ template, sections: manySections(sections, perSection + 3) }),
    );
    expect(over.fits).toBe(false);
  });

  it('throws on an out-of-range custom size', () => {
    expect(() => fitsTemplate(wall, { widthMm: 10, heightMm: 500 }, 1, 1)).toThrow(RangeError);
  });
});

describe('geometry', () => {
  it('keeps tiles at their true size and derives the slot from them', () => {
    const g = computeGeometry({
      template: TEMPLATES.wall_board,
      size: 'A2',
      slot: { priceFormat: 'full', slotWidth: 2 },
    });
    expect(g.tile).toEqual({ width: 14, height: 21 });
    expect(g.tilesPerSlot).toBe(5);
    expect(g.tilesWidth).toBeGreaterThan(5 * 14);
    expect(g.slotWidth).toBeGreaterThan(g.tilesWidth);
    expect(g.minRowHeight).toBeGreaterThan(21);
    const short = computeGeometry({
      template: TEMPLATES.wall_board,
      size: 'A2',
      slot: { priceFormat: 'short', slotWidth: 1 },
    });
    expect(short.tilesPerSlot).toBe(2);
    expect(short.slotWidth).toBeLessThan(g.slotWidth);
  });

  it('splits a tent card in two faces and honours landscape', () => {
    const tent = computeGeometry({ template: TEMPLATES.tent_card, size: 'A5' });
    expect(tent.panels).toBe(2);
    expect(tent.panel).toEqual({ width: 148, height: 105 });
    const landscape: PdfTemplate = {
      ...TEMPLATES.wall_board,
      layout: { ...TEMPLATES.wall_board.layout, orientation: 'landscape' },
    };
    expect(computeGeometry({ template: landscape, size: 'A2' }).trim).toEqual({
      width: 594,
      height: 420,
    });
  });

  it('drops columns that could not hold a slot', () => {
    const narrow: PdfTemplate = {
      ...TEMPLATES.table_stand,
      layout: { ...TEMPLATES.table_stand.layout, columns: 3 },
    };
    expect(computeGeometry({ template: narrow, size: 'A5' }).columns).toBe(1);
  });
});

describe('column packing', () => {
  it('never leaves a section title alone at the bottom of a column', () => {
    const blocks = buildBlocks([
      [1, 1, 1],
      [1, 1],
    ]);
    // limit 5: section(1.3) + 3 items = 4.3; the next title (1.3) alone would fit only without its item
    const columns = packColumns(blocks, 5);
    expect(columns).toHaveLength(2);
    expect(columns[1]?.[0]?.kind).toBe('section');
  });

  it('keeps the variants of one item together and balances columns', () => {
    const blocks = buildBlocks([[1, 3, 1, 1, 1, 1]]);
    const plan = planColumns(blocks, 2, 20);
    expect(plan.fits).toBe(true);
    expect(plan.sheets).toHaveLength(1);
    expect(plan.sheets[0]).toHaveLength(2);
    const overflow = planColumns(blocks, 1, 4);
    expect(overflow.fits).toBe(false);
    expect(overflow.sheets.length).toBeGreaterThan(1);
  });

  it('handles an empty menu', () => {
    expect(planColumns([], 2, 10)).toEqual({ sheets: [[]], maxUnits: 0, fits: true });
  });
});

describe('units, QR and theme helpers', () => {
  it('converts millimetres to points', () => {
    expect(mm(25.4)).toBeCloseTo(72, 6);
    expect(resolveSizeMm('A4')).toEqual({ width: 210, height: 297 });
    expect(resolveSizeMm('A4', 'landscape')).toEqual({ width: 297, height: 210 });
    expect(sizeLabel({ widthMm: 600, heightMm: 900 })).toBe('600x900mm');
    const box = printBox({ width: 100, height: 200 });
    expect(box.bleedMm).toBe(3);
    expect(box.slugMm).toBe(10);
    expect(box.pageWidthPt).toBeCloseTo(mm(120), 6);
  });

  it('qrSvg returns a standalone vector SVG', () => {
    const url = 'https://ordery.app/q/AbCdEfGhIjKlMnOpQrStUv';
    const svg = qrSvg(url);
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg.endsWith('</svg>')).toBe(true);
    expect(svg).toContain('<path');
    expect(svg).not.toContain('<image');
    const size = qrMatrix(url).size;
    expect(svg).toContain(`viewBox="0 0 ${size + 8} ${size + 8}"`);
    expect(qrSvg(url, { margin: 0, background: null, sizePx: 256, color: '#0f766e' })).toContain(
      'width="256"',
    );
    expect(qrSvg(url)).toBe(qrSvg(url));
    expect(qrSvg(url)).not.toBe(qrSvg(`${url}x`));
    expect(() => qrSvg('')).toThrow(RangeError);
    expect(() => qrSvg(url, { color: 'red"/><script>' })).toThrow(RangeError);
  });

  it('builds readable themes from any colour', () => {
    for (const color of ['#0f766e', '#ffee88', '#000000', 'ffffff', 'not-a-colour', null]) {
      for (const mode of ['light', 'dark'] as const) {
        const theme = resolveTheme(color, mode);
        expect(contrastRatio(theme.text, theme.background)).toBeGreaterThan(4.5);
        expect(contrastRatio(theme.frame, theme.background)).toBeGreaterThan(3);
        expect(contrastRatio(theme.primary, theme.background)).toBeGreaterThan(2.5);
      }
    }
    const custom = resolveTheme({
      primary: '#111111',
      onPrimary: '#ffffff',
      background: '#ffffff',
      text: '#000000',
      muted: '#555555',
      frame: '#222222',
    });
    expect(custom.primary).toBe('#111111');
  });
});
