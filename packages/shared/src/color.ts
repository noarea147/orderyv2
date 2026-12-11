/**
 * WCAG colour helpers (pure, no deps): pick a readable text colour on a venue theme colour.
 */

const HEX = /^#?([0-9a-f]{6})$/i;

/** WCAG relative luminance of `#rrggbb`, 0 (black) … 1 (white); `null` when not a hex colour. */
export function relativeLuminance(hex: string): number | null {
  const m = HEX.exec(hex.trim());
  if (!m?.[1]) return null;
  const n = parseInt(m[1], 16);
  const channel = (c: number): number => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

/** WCAG contrast ratio between two `#rrggbb` colours (1 … 21); 1 when either is invalid. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  if (la === null || lb === null) return 1;
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * The more readable of white and `dark` on `background` (higher contrast ratio wins). When neither
 * reaches WCAG AA (4.5:1) pure black does, so the text always passes. Invalid colours get white.
 */
export function readableTextOn(background: string, dark = '#1c1917', light = '#ffffff'): string {
  if (relativeLuminance(background) === null) return light;
  const best = contrastRatio(background, dark) > contrastRatio(background, light) ? dark : light;
  return contrastRatio(background, best) < 4.5 ? '#000000' : best;
}
