import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Font } from '@react-pdf/renderer';
import type { PhysicalMenuFontPair } from '@ordery/shared';

/** Latin + Arabic family used by each font pair (all bundled, SIL OFL 1.1). */
export const FONT_PAIRS: Record<PhysicalMenuFontPair, { latin: string; arabic: string }> = {
  cairo_inter: { latin: 'Inter', arabic: 'Cairo' },
  tajawal_inter: { latin: 'Inter', arabic: 'Tajawal' },
  amiri_playfair: { latin: 'PlayfairDisplay', arabic: 'Amiri' },
};

export const DEFAULT_FONT_PAIR: PhysicalMenuFontPair = 'cairo_inter';

const FAMILIES = ['Inter', 'PlayfairDisplay', 'Cairo', 'Tajawal', 'Amiri'] as const;
const PROBE_FILE = 'Inter-Regular.ttf';

let configuredDir: string | null = null;
let registeredDir: string | null = null;

/**
 * Overrides where the bundled TTF files are read from. Only needed when a bundler moves this module
 * away from its `fonts/` folder and none of the automatic lookups works (see `resolveFontsDir`).
 */
export function configureFonts(options: { dir: string }): void {
  configuredDir = resolve(options.dir);
  registeredDir = null;
}

function moduleDir(): string | null {
  try {
    return dirname(fileURLToPath(import.meta.url));
  } catch {
    return null;
  }
}

/**
 * Finds the `fonts/` directory. Order: `configureFonts()`, `ORDERY_PDF_FONTS_DIR`, next to this module,
 * then `node_modules/@ordery/pdf/fonts` and `packages/pdf/fonts` in the working directory and its parents
 * (covers Next.js, where the bundled module no longer sits next to the fonts).
 */
export function resolveFontsDir(): string {
  const candidates: string[] = [];
  if (configuredDir) candidates.push(configuredDir);
  const fromEnv = process.env.ORDERY_PDF_FONTS_DIR;
  if (fromEnv) candidates.push(resolve(fromEnv));
  const here = moduleDir();
  if (here) candidates.push(join(here, '..', 'fonts'), join(here, 'fonts'));
  let dir = process.cwd();
  for (let i = 0; i < 6; i += 1) {
    candidates.push(
      join(dir, 'node_modules', '@ordery', 'pdf', 'fonts'),
      join(dir, 'packages', 'pdf', 'fonts'),
    );
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  for (const candidate of candidates) {
    if (existsSync(join(candidate, PROBE_FILE))) return candidate;
  }
  throw new Error(
    `@ordery/pdf: bundled fonts not found. Set ORDERY_PDF_FONTS_DIR or call configureFonts({ dir }). Looked in: ${candidates.join(', ')}`,
  );
}

/** Registers the bundled fonts with react-pdf (idempotent). Called by every renderer. */
export function ensureFonts(): void {
  const dir = resolveFontsDir();
  if (registeredDir === dir) return;
  for (const family of FAMILIES) {
    Font.register({
      family,
      fonts: [
        { src: join(dir, `${family}-Regular.ttf`), fontWeight: 400 },
        { src: join(dir, `${family}-Bold.ttf`), fontWeight: 700 },
      ],
    });
  }
  // Menu item names must never be hyphenated ("cap-pucino"): break only at spaces.
  Font.registerHyphenationCallback((word) => [word]);
  registeredDir = dir;
}

const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFC]/;

export function hasArabic(text: string): boolean {
  return ARABIC_RE.test(text);
}

export interface FontSet {
  latin: string;
  arabic: string;
  /** Family able to draw `text`: the Arabic family as soon as the text contains Arabic letters. */
  for(text: string): string;
}

export function fontSet(pair: PhysicalMenuFontPair = DEFAULT_FONT_PAIR): FontSet {
  const families = FONT_PAIRS[pair] ?? FONT_PAIRS[DEFAULT_FONT_PAIR];
  return {
    ...families,
    for: (text: string) => (hasArabic(text) ? families.arabic : families.latin),
  };
}
