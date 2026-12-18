import type { ReactElement } from 'react';
import { Document, Line, Page, Rect, Svg } from '@react-pdf/renderer';
import {
  APP_NAME,
  BLANK_TILE,
  PRINT_BLEED_MM,
  TILE_CHARS,
  totalTiles,
  type PhysicalMenuFontPair,
  type TileChar,
  type TileCounts,
} from '@ordery/shared';
import { fontSet } from './fonts';
import { REGISTRATION_COLOR, Text, View, h, renderPdf } from './primitives';
import { mix, readableOn, resolveTheme, type MenuColorTheme, type ThemeMode } from './theme';
import { mm, resolveSizeMm, sizeLabel, type SizeInput, type SizeMm } from './units';

export interface TileSheetPdfInput {
  /** Physical tile size in mm (`resolveTileMm(template)`). */
  tileMm: { width: number; height: number };
  /** Tiles to produce: `digitKit.total` (needed + spares, all copies), or a refill kit. */
  counts: TileCounts;
  venueName?: string;
  /** Press sheet. Default A4 portrait. */
  sheetSize?: SizeInput;
  sheetOrientation?: 'portrait' | 'landscape';
  fontPair?: PhysicalMenuFontPair;
  /** Same theme as the menu, so tiles match the board. */
  colorTheme?: string | MenuColorTheme | null;
  themeMode?: ThemeMode;
  /** Overrides the tile face colours derived from the theme. */
  tileStyle?: { background?: string; color?: string };
  /** Thin guide lines between tiles (for hand cutting). Default true. */
  cutLines?: boolean;
  /** Bleed around the tile block. Default 3 mm. */
  bleedMm?: number;
}

/** Outer margin of the sheet: bleed + cut ticks. */
const SHEET_MARGIN_MM = 12;
/** Strip at the top for the job description. */
const SHEET_INFO_MM = 7;
const TICK_MM = 4;

export interface TileSheetLayout {
  sheet: SizeMm;
  columns: number;
  rows: number;
  perPage: number;
  pages: number;
  totalTiles: number;
}

/** Grid of the tile sheet (how many tiles per sheet, how many sheets). */
export function tileSheetLayout(
  input: Pick<TileSheetPdfInput, 'tileMm' | 'counts' | 'sheetSize' | 'sheetOrientation'>,
): TileSheetLayout {
  const { width, height } = input.tileMm;
  if (!(width > 0) || !(height > 0)) throw new RangeError('tileMm must be positive');
  const sheet = resolveSizeMm(input.sheetSize ?? 'A4', input.sheetOrientation ?? 'portrait', 'A4');
  const columns = Math.floor((sheet.width - 2 * SHEET_MARGIN_MM + 1e-6) / width);
  const rows = Math.floor((sheet.height - 2 * SHEET_MARGIN_MM - SHEET_INFO_MM + 1e-6) / height);
  if (columns < 1 || rows < 1)
    throw new RangeError(
      `a ${width}×${height} mm tile does not fit on a ${sizeLabel(input.sheetSize ?? 'A4')} sheet; use a bigger sheetSize`,
    );
  const total = totalTiles(input.counts);
  const perPage = columns * rows;
  return {
    sheet,
    columns,
    rows,
    perPage,
    pages: Math.max(1, Math.ceil(total / perPage)),
    totalTiles: total,
  };
}

function expand(counts: TileCounts): TileChar[] {
  const tiles: TileChar[] = [];
  for (const ch of TILE_CHARS) {
    const n = Math.max(0, Math.floor(counts[ch] ?? 0));
    for (let i = 0; i < n; i += 1) tiles.push(ch);
  }
  return tiles;
}

/**
 * Tile sheet: every digit tile (0–9 and blanks) at true size, butted together on press sheets with
 * cut ticks on all four sides. Print at 100 % (no "fit to page").
 */
export async function renderTileSheetPdf(input: TileSheetPdfInput): Promise<Buffer> {
  const layout = tileSheetLayout(input);
  const tiles = expand(input.counts);
  const fonts = fontSet(input.fontPair);
  const theme = resolveTheme(input.colorTheme, input.themeMode ?? 'light');
  const face = input.tileStyle?.background ?? theme.text;
  const ink = input.tileStyle?.color ?? readableOn(face);
  const guide = mix(face, ink, 0.35);
  const bleed = input.bleedMm ?? PRINT_BLEED_MM;
  const cutLines = input.cutLines !== false;

  const tw = input.tileMm.width;
  const th = input.tileMm.height;
  const { sheet } = layout;
  const pageW = mm(sheet.width);
  const pageH = mm(sheet.height);
  const originX = (sheet.width - layout.columns * tw) / 2;
  const originY = SHEET_MARGIN_MM + SHEET_INFO_MM;
  const fontSize = Math.min(th * 0.7, tw * 1.25);

  const pages: ReactElement[] = [];
  for (let p = 0; p < layout.pages; p += 1) {
    const slice = tiles.slice(p * layout.perPage, (p + 1) * layout.perPage);
    const usedRows = Math.max(1, Math.ceil(slice.length / layout.columns));
    const usedCols = Math.min(layout.columns, Math.max(1, slice.length));
    const shapes: ReactElement[] = [];
    const faces: ReactElement[] = [];

    // Tile faces, each grown by the bleed (same colour, so neighbours simply overlap).
    slice.forEach((_, i) => {
      const col = i % layout.columns;
      const row = Math.floor(i / layout.columns);
      shapes.push(
        h(Rect, {
          key: `b${i}`,
          x: mm(originX + col * tw - bleed),
          y: mm(originY + row * th - bleed),
          width: mm(tw + 2 * bleed),
          height: mm(th + 2 * bleed),
          fill: face,
        }),
      );
    });
    if (cutLines) {
      // Hairline around every tile: the cut guide for scissors or a craft knife.
      slice.forEach((_, i) => {
        const col = i % layout.columns;
        const row = Math.floor(i / layout.columns);
        shapes.push(
          h(Rect, {
            key: `g${i}`,
            x: mm(originX + col * tw),
            y: mm(originY + row * th),
            width: mm(tw),
            height: mm(th),
            fill: 'none',
            stroke: guide,
            strokeWidth: 0.25,
          }),
        );
      });
    }
    // Cut ticks outside the bleed, on all four sides of the block.
    const top = originY;
    const bottom = originY + usedRows * th;
    const left = originX;
    const right = originX + usedCols * tw;
    const tick = (key: string, x1: number, y1: number, x2: number, y2: number) =>
      shapes.push(
        h(Line, {
          key,
          x1: mm(x1),
          y1: mm(y1),
          x2: mm(x2),
          y2: mm(y2),
          stroke: REGISTRATION_COLOR,
          strokeWidth: 0.35,
        }),
      );
    for (let c = 0; c <= usedCols; c += 1) {
      const x = originX + c * tw;
      tick(`tt${c}`, x, top - bleed - TICK_MM, x, top - bleed);
      tick(`tb${c}`, x, bottom + bleed, x, bottom + bleed + TICK_MM);
    }
    for (let r = 0; r <= usedRows; r += 1) {
      const y = originY + r * th;
      tick(`tl${r}`, left - bleed - TICK_MM, y, left - bleed, y);
      tick(`tr${r}`, right + bleed, y, right + bleed + TICK_MM, y);
    }

    slice.forEach((ch, i) => {
      if (ch === BLANK_TILE) return;
      const col = i % layout.columns;
      const row = Math.floor(i / layout.columns);
      const children: ReactElement[] = [
        h(
          Text,
          {
            key: 'd',
            style: {
              fontFamily: fonts.latin,
              fontWeight: 700,
              fontSize: mm(fontSize),
              lineHeight: 1,
              color: ink,
              textAlign: 'center',
            },
          },
          ch,
        ),
      ];
      // 6 and 9 get a bar under the digit so they are never mounted upside down.
      if (ch === '6' || ch === '9')
        children.push(
          h(View, {
            key: 'u',
            style: {
              position: 'absolute',
              left: mm(tw * 0.3),
              width: mm(tw * 0.4),
              bottom: mm(th * 0.07),
              height: Math.max(0.6, mm(th * 0.025)),
              backgroundColor: ink,
            },
          }),
        );
      faces.push(
        h(
          View,
          {
            key: `f${i}`,
            style: {
              position: 'absolute',
              left: mm(originX + col * tw),
              top: mm(originY + row * th),
              width: mm(tw),
              height: mm(th),
              justifyContent: 'center',
              alignItems: 'center',
            },
          },
          ...children,
        ),
      );
    });

    const info = `${APP_NAME} · ${input.venueName ? `${input.venueName} · ` : ''}digit tiles ${tw}×${th} mm · ${layout.totalTiles} tiles · sheet ${p + 1}/${layout.pages} · print at 100%`;
    pages.push(
      h(
        Page,
        { key: `p${p}`, size: [pageW, pageH], style: { backgroundColor: '#ffffff' } },
        h(
          Svg,
          {
            // 1 pt short of the page: an element as tall as the page would be pushed to a new page.
            width: pageW,
            height: pageH - 1,
            viewBox: `0 0 ${pageW} ${pageH - 1}`,
            style: { position: 'absolute', left: 0, top: 0 },
          },
          ...shapes,
        ),
        ...faces,
        h(
          Text,
          {
            style: {
              position: 'absolute',
              left: mm(SHEET_MARGIN_MM),
              top: mm(3),
              width: mm(sheet.width - 2 * SHEET_MARGIN_MM),
              fontFamily: fonts.for(info),
              fontSize: 6.5,
              color: '#444444',
              maxLines: 1,
            },
          },
          info,
        ),
      ),
    );
  }

  return renderPdf(
    h(
      Document,
      {
        title: `${input.venueName ?? APP_NAME} — digit tiles`,
        author: APP_NAME,
        creator: APP_NAME,
        subject: 'Digit tile sheet (cut at the ticks)',
      },
      ...pages,
    ),
  );
}
