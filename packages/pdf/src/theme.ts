/** Colours of a printed menu. All values are `#rrggbb`. */
export interface MenuColorTheme {
  /** Accent: header band, section titles, rules. */
  primary: string;
  /** Text drawn on top of `primary`. */
  onPrimary: string;
  /** Page background (extends into the bleed). */
  background: string;
  /** Item names. */
  text: string;
  /** Descriptions, captions. */
  muted: string;
  /** Dashed outline of the empty tile frames, printed comma and currency suffix. */
  frame: string;
}

export type ThemeMode = 'light' | 'dark';

export const DEFAULT_THEME_COLOR = '#B5542B';

const HEX_RE = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

interface Rgb {
  r: number;
  g: number;
  b: number;
}

export function parseHex(hex: string): Rgb | null {
  const m = HEX_RE.exec(hex.trim());
  if (!m || !m[1]) return null;
  let v = m[1];
  if (v.length === 3)
    v = v
      .split('')
      .map((c) => c + c)
      .join('');
  const n = Number.parseInt(v, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function toHex({ r, g, b }: Rgb): string {
  const part = (v: number) =>
    Math.round(Math.min(255, Math.max(0, v)))
      .toString(16)
      .padStart(2, '0');
  return `#${part(r)}${part(g)}${part(b)}`;
}

/** Linear blend: `amount` 0 → `a`, 1 → `b`. */
export function mix(a: string, b: string, amount: number): string {
  const ca = parseHex(a);
  const cb = parseHex(b);
  if (!ca || !cb) return a;
  return toHex({
    r: ca.r + (cb.r - ca.r) * amount,
    g: ca.g + (cb.g - ca.g) * amount,
    b: ca.b + (cb.b - ca.b) * amount,
  });
}

/** WCAG relative luminance, 0 (black) … 1 (white). */
export function luminance(hex: string): number {
  const c = parseHex(hex);
  if (!c) return 0;
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Black or white, whichever reads better on `background`. */
export function readableOn(background: string): string {
  return contrastRatio(background, '#ffffff') >= contrastRatio(background, '#1a1a1a')
    ? '#ffffff'
    : '#1a1a1a';
}

/**
 * Builds a print theme from the venue's theme colour. An invalid colour falls back to
 * {@link DEFAULT_THEME_COLOR}. `light` = warm paper background, `dark` = the colour itself as background.
 */
export function resolveTheme(
  color?: string | MenuColorTheme | null,
  mode: ThemeMode = 'light',
): MenuColorTheme {
  if (color && typeof color === 'object') return color;
  const parsed = color ? parseHex(color) : null;
  const base = parsed ? toHex(parsed) : DEFAULT_THEME_COLOR;
  if (mode === 'dark') {
    const background = luminance(base) > 0.18 ? mix(base, '#000000', 0.55) : base;
    const text = '#ffffff';
    return {
      primary: mix(base, '#ffffff', 0.72),
      onPrimary: '#1a1a1a',
      background,
      text,
      muted: mix(background, '#ffffff', 0.7),
      frame: mix(background, '#ffffff', 0.8),
    };
  }
  // Light: keep the accent readable on paper (darken very pale colours).
  let primary = base;
  for (let i = 0; i < 8 && contrastRatio(primary, '#fffdf8') < 3.2; i += 1) {
    primary = mix(primary, '#000000', 0.15);
  }
  return {
    primary,
    onPrimary: readableOn(primary),
    background: mix('#fffdf8', primary, 0.03),
    text: '#1f1b18',
    muted: '#6b635c',
    frame: '#3d3833',
  };
}
