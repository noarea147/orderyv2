import { describe, expect, it } from 'vitest';
import { contrastRatio, readableTextOn, relativeLuminance } from '../src/color';

const DARK = '#1c1917';
const WHITE = '#ffffff';

describe('color helpers', () => {
  it('computes WCAG luminance and contrast', () => {
    expect(relativeLuminance('#000000')).toBe(0);
    expect(relativeLuminance('#ffffff')).toBeCloseTo(1, 5);
    expect(relativeLuminance('nope')).toBeNull();
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 1);
    expect(contrastRatio('#ffffff', '#ffffff')).toBe(1);
  });

  it('picks dark text on mid-luminance theme colours (seeded venues that failed AA with white)', () => {
    for (const bg of ['#CA8A04', '#D97706', '#0891B2', '#0D9488']) {
      expect(contrastRatio(bg, WHITE)).toBeLessThan(4.5);
      expect(readableTextOn(bg, DARK, WHITE)).toBe(DARK);
      expect(contrastRatio(bg, DARK)).toBeGreaterThan(contrastRatio(bg, WHITE));
    }
  });

  it('always reaches WCAG AA, whatever the theme colour', () => {
    for (let n = 0; n < 0x1000000; n += 7919) {
      const bg = `#${n.toString(16).padStart(6, '0')}`;
      expect(contrastRatio(bg, readableTextOn(bg)), bg).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps white text on dark theme colours and on invalid input', () => {
    for (const bg of ['#B5542B', '#1E3A8A', '#000000', '#7C2D12']) {
      expect(readableTextOn(bg, DARK, WHITE)).toBe(WHITE);
    }
    expect(readableTextOn('not-a-colour')).toBe(WHITE);
    expect(readableTextOn('#FDE68A')).toBe(DARK);
  });
});
