#!/usr/bin/env node
/**
 * Copies the static TTF files this package bundles from the @expo-google-fonts/* dev dependencies
 * into ./fonts (committed). Run it only to refresh the fonts: `pnpm --filter @ordery/pdf fonts:copy`.
 * All five families are licensed under the SIL Open Font License 1.1 (one licence file per family: fonts/OFL-<Family>.txt).
 */
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '..', 'fonts');
const require = createRequire(import.meta.url);

/** [package, file prefix, output family name] */
const FAMILIES = [
  ['cairo', 'Cairo', 'Cairo'],
  ['tajawal', 'Tajawal', 'Tajawal'],
  ['amiri', 'Amiri', 'Amiri'],
  ['inter', 'Inter', 'Inter'],
  ['playfair-display', 'PlayfairDisplay', 'PlayfairDisplay'],
];
const WEIGHTS = [
  ['400Regular', 'Regular'],
  ['700Bold', 'Bold'],
];

mkdirSync(out, { recursive: true });
for (const [pkg, prefix, family] of FAMILIES) {
  const root = dirname(require.resolve(`@expo-google-fonts/${pkg}/package.json`));
  for (const [weight, suffix] of WEIGHTS) {
    const nested = join(root, weight, `${prefix}_${weight}.ttf`);
    const flat = join(root, `${prefix}_${weight}.ttf`);
    const src = existsSync(nested) ? nested : flat;
    copyFileSync(src, join(out, `${family}-${suffix}.ttf`));
    console.info(`copied ${family}-${suffix}.ttf`);
  }
  const license = join(root, 'LICENSE_FONT');
  if (existsSync(license)) copyFileSync(license, join(out, `OFL-${family}.txt`));
}
