import { createElement as h, type ReactElement } from 'react';
import {
  Circle,
  Image,
  Line,
  Path,
  Rect,
  Svg,
  Text,
  View,
  renderToBuffer,
  type DocumentProps,
  type Styles,
} from '@react-pdf/renderer';

/** One react-pdf style object. */
export type Sty = Styles[string];
import { ensureFonts } from './fonts';
import { qrMatrix, qrPath, type QrErrorCorrection } from './qr';
import { MARK_LENGTH_MM, mm, type PrintBox } from './units';

/**
 * A raster image for react-pdf: a file path, an http(s) URL, a `data:` URI, or raw bytes.
 * Only **PNG and JPEG** are supported (convert WebP uploads with sharp first).
 */
export type PdfImage = string | { data: Buffer; format: 'png' | 'jpg' };

export const REGISTRATION_COLOR = '#000000';

/** Renders a react-pdf document to a Node Buffer (fonts are registered first). */
export async function renderPdf(document: ReactElement<DocumentProps>): Promise<Buffer> {
  ensureFonts();
  return renderToBuffer(document);
}

export function PdfImageView(props: {
  src: PdfImage;
  width: number;
  height: number;
}): ReactElement {
  return h(Image, {
    src: props.src,
    style: { width: props.width, height: props.height, objectFit: 'contain' },
  });
}

export interface CropMarksProps {
  box: PrintBox;
  /** Extra fold marks (dashed) at this distance from the top trim edge, in mm. */
  foldAtMm?: number[];
}

/** Corner crop marks in the slug, starting at the bleed edge so they never print inside the trim. */
export function CropMarks({ box, foldAtMm = [] }: CropMarksProps): ReactElement {
  const slug = mm(box.slugMm);
  const bleed = mm(box.bleedMm);
  const len = mm(MARK_LENGTH_MM);
  const w = mm(box.trim.width);
  const hgt = mm(box.trim.height);
  const x0 = slug;
  const x1 = slug + w;
  const y0 = slug;
  const y1 = slug + hgt;
  const lines: ReactElement[] = [];
  const line = (xa: number, ya: number, xb: number, yb: number, dashed = false) =>
    lines.push(
      h(Line, {
        key: lines.length,
        x1: xa,
        y1: ya,
        x2: xb,
        y2: yb,
        stroke: REGISTRATION_COLOR,
        strokeWidth: 0.35,
        ...(dashed ? { strokeDasharray: '2 1.5' } : {}),
      }),
    );
  for (const y of [y0, y1]) {
    line(x0 - bleed - len, y, x0 - bleed, y);
    line(x1 + bleed, y, x1 + bleed + len, y);
  }
  for (const x of [x0, x1]) {
    line(x, y0 - bleed - len, x, y0 - bleed);
    line(x, y1 + bleed, x, y1 + bleed + len);
  }
  for (const fold of foldAtMm) {
    const y = y0 + mm(fold);
    line(x0 - bleed - len, y, x0 - bleed, y, true);
    line(x1 + bleed, y, x1 + bleed + len, y, true);
  }
  return h(
    Svg,
    {
      // 1 pt short of the page: an element as tall as the page would be pushed to a new page.
      width: box.pageWidthPt,
      height: box.pageHeightPt - 1,
      viewBox: `0 0 ${box.pageWidthPt} ${box.pageHeightPt - 1}`,
      style: { position: 'absolute', left: 0, top: 0 },
    },
    ...lines,
  );
}

/** One line of technical info for the printer, drawn in the slug below the trim. */
export function SlugLine(props: { box: PrintBox; text: string; fontFamily: string }): ReactElement {
  const { box } = props;
  return h(
    Text,
    {
      style: {
        position: 'absolute',
        left: mm(box.slugMm + 2),
        width: mm(Math.max(10, box.trim.width - 4)),
        top: box.pageHeightPt - mm(box.slugMm - box.bleedMm) + 2,
        fontSize: 5,
        fontFamily: props.fontFamily,
        color: '#555555',
        textAlign: 'center',
        maxLines: 1,
      },
    },
    props.text,
  );
}

export interface QrVectorProps {
  value: string;
  /** Outer size in points, quiet zone included. */
  size: number;
  color?: string;
  background?: string;
  /** Quiet zone in modules. Default 2 (the white plate adds the rest). */
  margin?: number;
  errorCorrection?: QrErrorCorrection;
}

/** QR code drawn as one vector path on a light plate. */
export function QrVector(props: QrVectorProps): ReactElement {
  const matrix = qrMatrix(props.value, props.errorCorrection ?? 'Q');
  const margin = props.margin ?? 2;
  const total = matrix.size + margin * 2;
  return h(
    Svg,
    { width: props.size, height: props.size, viewBox: `0 0 ${total} ${total}` },
    h(Rect, { x: 0, y: 0, width: total, height: total, fill: props.background ?? '#ffffff' }),
    h(Path, { d: qrPath(matrix, 1, margin), fill: props.color ?? '#000000' }),
  );
}

export interface SlotFramesProps {
  /** Dinar digits. */
  slotWidth: number;
  /** Total tiles in the slot (dinars + millimes digits). */
  tiles: number;
  tileWidth: number;
  tileHeight: number;
  tileGap: number;
  commaWidth: number;
  color: string;
}

/**
 * The empty price slot: one dashed frame per tile — each frame is exactly one tile in size, the dash is
 * centred on the tile edge — and the fixed printed comma after the dinar digits. All sizes in points.
 */
export function SlotFrames(props: SlotFramesProps): ReactElement {
  const { tiles, tileWidth: tw, tileHeight: th, tileGap: g, commaWidth: cw } = props;
  const stroke = Math.min(1.2, Math.max(0.4, th * 0.012));
  const pad = stroke;
  const dash = Math.max(1.2, tw * 0.09);
  const children: ReactElement[] = [];
  let x = pad;
  for (let i = 0; i < tiles; i += 1) {
    children.push(
      h(Rect, {
        key: `t${i}`,
        x,
        y: pad,
        width: tw,
        height: th,
        fill: 'none',
        stroke: props.color,
        strokeWidth: stroke,
        strokeDasharray: `${dash} ${dash * 0.7}`,
      }),
    );
    x += tw;
    if (i === props.slotWidth - 1) {
      // Printed comma, sitting on the baseline of the tiles.
      const r = Math.min(cw * 0.26, th * 0.07);
      const cx = x + g / 2 + cw / 2;
      const cy = pad + th - r * 1.6;
      children.push(
        h(Circle, { key: 'c', cx, cy, r, fill: props.color }),
        h(Path, {
          key: 'ct',
          d: `M${cx + r} ${cy}L${cx - r * 0.9} ${cy + r * 2.9}L${cx - r * 0.35} ${cy + r * 0.2}Z`,
          fill: props.color,
        }),
      );
      x += cw + g;
    } else if (i < tiles - 1) {
      x += g;
    }
  }
  const width = x + pad;
  const height = th + pad * 2;
  return h(Svg, { width, height, viewBox: `0 0 ${width} ${height}` }, ...children);
}

export { h, Text, View };
