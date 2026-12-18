/**
 * Renders sample PDFs for a visual check: `pnpm --filter @ordery/pdf samples [outDir]`
 * (default: <os tmp>/ordery-pdf-samples).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  renderInvoicePdf,
  renderPhysicalMenuPdf,
  renderSwapGuidePdf,
  renderTableQrSheetPdf,
  renderTileSheetPdf,
  resolveTileMm,
} from '../src/index';
import {
  DIGIT_KIT,
  TABLES,
  TEMPLATES,
  invoiceInput,
  menuInput,
  swapGuideInput,
} from '../test/fixtures';

const out = resolve(process.argv[2] ?? join(tmpdir(), 'ordery-pdf-samples'));
mkdirSync(out, { recursive: true });

const jobs: [string, () => Promise<Buffer>][] = [
  ['menu-wall-fr.pdf', () => renderPhysicalMenuPdf(menuInput())],
  [
    'menu-wall-ar.pdf',
    () => renderPhysicalMenuPdf(menuInput({ language: 'ar', fontPair: 'tajawal_inter' })),
  ],
  [
    'menu-wall-bilingual-dark.pdf',
    () =>
      renderPhysicalMenuPdf(
        menuInput({ language: 'fr_ar', fontPair: 'amiri_playfair', themeMode: 'dark' }),
      ),
  ],
  [
    'menu-stand-tables.pdf',
    () =>
      renderPhysicalMenuPdf(
        menuInput({
          template: TEMPLATES.table_stand,
          size: 'A5',
          language: 'fr_ar',
          sections: menuInput().sections.slice(0, 2),
          qr: { mode: 'per_table', tables: TABLES.slice(0, 3) },
        }),
      ),
  ],
  [
    'menu-tent.pdf',
    () =>
      renderPhysicalMenuPdf(
        menuInput({
          template: TEMPLATES.tent_card,
          size: 'A5',
          sections: menuInput().sections.slice(0, 1),
        }),
      ),
  ],
  [
    'menu-sticker.pdf',
    () =>
      renderPhysicalMenuPdf(
        menuInput({
          template: TEMPLATES.sticker,
          size: 'A6',
          priceFormat: 'short',
          sections: menuInput().sections.slice(1, 2),
        }),
      ),
  ],
  [
    'tiles.pdf',
    () =>
      renderTileSheetPdf({
        tileMm: resolveTileMm(TEMPLATES.wall_board),
        counts: DIGIT_KIT.total,
        venueName: 'Café El Marsa',
        colorTheme: '#0f766e',
      }),
  ],
  ['invoice-fr.pdf', () => renderInvoicePdf(invoiceInput({ refundedMillimes: 4500 }))],
  [
    'invoice-ar.pdf',
    () =>
      renderInvoicePdf(
        invoiceInput({
          locale: 'ar',
          refundedMillimes: 4500,
          items: [{ description: 'اشتراك', detail: 'برو · تجديد', amountMillimes: 39000 }],
        }),
      ),
  ],
  ['swap-guide-fr.pdf', () => renderSwapGuidePdf(swapGuideInput())],
  ['swap-guide-ar.pdf', () => renderSwapGuidePdf(swapGuideInput({ locale: 'ar' }))],
  [
    'table-qr.pdf',
    () =>
      renderTableQrSheetPdf({
        venue: { name: 'Café El Marsa' },
        tables: TABLES,
        venueQr: { url: 'https://ordery.app/v/cafe-el-marsa' },
        colorTheme: '#0f766e',
      }),
  ],
];

for (const [name, job] of jobs) {
  const started = Date.now();
  const pdf = await job();
  writeFileSync(join(out, name), pdf);
  console.info(`${name}  ${(pdf.length / 1024).toFixed(1)} kB  ${Date.now() - started} ms`);
}
console.info(`written to ${out}`);
