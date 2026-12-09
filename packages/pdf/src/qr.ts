import QRCode from 'qrcode';

export type QrErrorCorrection = 'L' | 'M' | 'Q' | 'H';

export interface QrMatrix {
  /** Modules per side (without quiet zone). */
  size: number;
  /** `true` = dark module. */
  isDark(row: number, col: number): boolean;
}

/** Encodes `text` and returns the module matrix (print default: error correction `Q`). */
export function qrMatrix(text: string, errorCorrection: QrErrorCorrection = 'Q'): QrMatrix {
  if (text.length === 0) throw new RangeError('QR content must not be empty');
  const qr = QRCode.create(text, { errorCorrectionLevel: errorCorrection });
  const { size, data } = qr.modules;
  return {
    size,
    isDark: (row, col) => data[row * size + col] === 1,
  };
}

function trim(n: number): string {
  return Number(n.toFixed(3)).toString();
}

/**
 * Vector path for the dark modules, in a coordinate system where one module is `moduleSize` wide and the
 * symbol starts at (`offset`, `offset`). Horizontal runs are merged so the path stays small.
 */
export function qrPath(matrix: QrMatrix, moduleSize = 1, offset = 0): string {
  const parts: string[] = [];
  for (let row = 0; row < matrix.size; row += 1) {
    let col = 0;
    while (col < matrix.size) {
      if (!matrix.isDark(row, col)) {
        col += 1;
        continue;
      }
      let end = col;
      while (end + 1 < matrix.size && matrix.isDark(row, end + 1)) end += 1;
      const x = offset + col * moduleSize;
      const y = offset + row * moduleSize;
      const w = (end - col + 1) * moduleSize;
      parts.push(`M${trim(x)} ${trim(y)}h${trim(w)}v${trim(moduleSize)}h-${trim(w)}z`);
      col = end + 1;
    }
  }
  return parts.join('');
}

export interface QrSvgOptions {
  errorCorrection?: QrErrorCorrection;
  /** Quiet zone in modules. Default 4 (the QR standard). */
  margin?: number;
  /** Module colour. Default `#000000`. */
  color?: string;
  /** Background colour, or `null` for transparent. Default `#ffffff`. */
  background?: string | null;
  /** Adds `width`/`height` attributes in pixels; omitted = scalable (viewBox only). */
  sizePx?: number;
}

const COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;

function safeColor(value: string, label: string): string {
  if (!COLOR_RE.test(value)) throw new RangeError(`${label} must be a hex colour`);
  return value;
}

/** Standalone SVG string (one `<path>`, crisp edges) for a QR code encoding `url`. */
export function qrSvg(url: string, options: QrSvgOptions = {}): string {
  const matrix = qrMatrix(url, options.errorCorrection ?? 'Q');
  const margin = Math.max(0, Math.floor(options.margin ?? 4));
  const total = matrix.size + margin * 2;
  const color = safeColor(options.color ?? '#000000', 'color');
  const background =
    options.background === null ? null : safeColor(options.background ?? '#ffffff', 'background');
  const dims =
    options.sizePx && options.sizePx > 0
      ? ` width="${Math.round(options.sizePx)}" height="${Math.round(options.sizePx)}"`
      : '';
  const bg = background ? `<rect width="${total}" height="${total}" fill="${background}"/>` : '';
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}"${dims} shape-rendering="crispEdges">` +
    `${bg}<path fill="${color}" d="${qrPath(matrix, 1, margin)}"/></svg>`
  );
}
