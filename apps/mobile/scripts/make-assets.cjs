// Generates the app icon / splash PNGs from inline SVG (run once: node scripts/make-assets.cjs).
// Uses the sharp copy installed for @tawla/web.
const path = require('path');
const sharp = require(require.resolve('sharp', { paths: [path.resolve(__dirname, '../../web')] }));

const TERRACOTTA = '#A5411D';
const SAND = '#FBF7F1';
// A stylised café table seen from the side: round top + pedestal, with a cup on it.
const mark = (color) => `
  <g fill="${color}">
    <rect x="300" y="430" width="424" height="56" rx="28"/>
    <rect x="486" y="486" width="52" height="250"/>
    <rect x="390" y="720" width="244" height="44" rx="22"/>
    <path d="M430 300h150v80a50 50 0 0 1-50 50h-50a50 50 0 0 1-50-50z"/>
    <path d="M580 320h26a36 36 0 0 1 0 72h-26v-22h26a14 14 0 0 0 0-28h-26z"/>
    <path d="M470 270c-14-26 14-38 0-64M520 270c-14-26 14-38 0-64" stroke="${color}" stroke-width="14" fill="none" stroke-linecap="round"/>
  </g>`;
const icon = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><rect width="1024" height="1024" rx="0" fill="${TERRACOTTA}"/>${mark(SAND)}</svg>`;
const adaptive = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><g transform="translate(154 154) scale(0.7)">${mark(SAND)}</g></svg>`;
const splash = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><circle cx="512" cy="512" r="380" fill="${TERRACOTTA}"/><g transform="translate(102 102) scale(0.8)">${mark(SAND)}</g></svg>`;

(async () => {
  const out = path.resolve(__dirname, '../assets');
  await sharp(Buffer.from(icon)).png().toFile(path.join(out, 'icon.png'));
  await sharp(Buffer.from(adaptive)).png().toFile(path.join(out, 'adaptive-icon.png'));
  await sharp(Buffer.from(splash)).png().toFile(path.join(out, 'splash.png'));
  console.info('assets written');
})();
