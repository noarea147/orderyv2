# Contract — `@ordery/pdf`

Print-ready vector PDFs for the physical menu shop (§8) and table QR codes (§6.5). **Node only**, consumed **as
source** (no build), no database access: plain typed inputs in, `Promise<Buffer>` out.

```ts
import {
  renderPhysicalMenuPdf,
  renderTileSheetPdf,
  renderSwapGuidePdf,
  renderTableQrSheetPdf,
  buildPartnerSpec,
  fitsTemplate,
  qrSvg,
} from '@ordery/pdf';
```

## Setup per consumer

- Dependency: `"@ordery/pdf": "workspace:*"`.
- Next.js (`apps/web/next.config`): `transpilePackages: ['@ordery/shared', '@ordery/pdf']` **and**
  `serverExternalPackages: ['@react-pdf/renderer']`. Call the renderers only from Node route handlers
  (`export const runtime = 'nodejs'`), never from the edge runtime or client components.
- Fonts (10 TTF files in `packages/pdf/fonts`, SIL OFL) are found automatically: next to the module, then
  `node_modules/@ordery/pdf/fonts` / `packages/pdf/fonts` in the working directory and up to 5 parents. For a
  deployment that copies files elsewhere (standalone Docker image, serverless bundle) set **`ORDERY_PDF_FONTS_DIR`**
  (absolute path, new env var) or call `configureFonts({ dir })`, and make sure the folder is shipped
  (Next: `outputFileTracingIncludes: { '/api/**': ['../../packages/pdf/fonts/**'] }`).
- Images (`PdfImage`, used for logos): file path, http(s) URL, `data:` URI or `{ data: Buffer, format: 'png' | 'jpg' }`.
  **PNG / JPEG only** — uploads are stored as WebP, so convert first: `await sharp(buf).png().toBuffer()`.
- Scripts: `pnpm --filter @ordery/pdf lint | typecheck | test` (Vitest, 43 tests), `samples [outDir]` (writes 10
  sample PDFs for a visual check), `fonts:copy` (refreshes `fonts/` from the `@expo-google-fonts/*` dev deps).

Conventions: all dimensions in **millimetres**; tiles strings, tile counts, slot width and formats are the
`@ordery/shared` ones (`priceToTiles`, `computeDigitKit`, `computeSlotWidth`, `planSwapGuide`).

---

## Shared input types

```ts
type SizeInput =
  PhysicalMenuSize /* 'A1'…'A6' | 'custom' */ | { widthMm: number; heightMm: number };
// 'custom' without dimensions falls back to the template's reference size. Sides must be 40–2000 mm.

interface PdfTemplateLayout {
  // = TemplateLayout from @ordery/shared (PhysicalMenuTemplate.layout JSON)
  columns: number; // max columns; fewer are used if a column could not hold a slot + text
  capacity: number; // max price rows at the reference size
  orientation?: 'portrait' | 'landscape'; // default portrait
  tileMm: { width: number; height: number }; // physical tile size — constant for every paper size
  showDescriptions?: boolean; // default true
  qr?: 'venue' | 'per_table' | 'none';
}
interface PdfTemplate {
  format: PhysicalMenuFormat; // wall_board | table_stand | sticker | tent_card
  layout: PdfTemplateLayout;
  sizes?: readonly PhysicalMenuSize[]; // first non-custom entry = reference size for layout.capacity
  code?: string;
  name?: string;
}
// A PhysicalMenuTemplate row / PhysicalMenuTemplateDto can be passed directly.

interface LocalizedText {
  fr?: string | null;
  ar?: string | null;
  en?: string | null;
}
type PdfImage = string | { data: Buffer; format: 'png' | 'jpg' };
interface MenuColorTheme {
  primary;
  onPrimary;
  background;
  text;
  muted;
  frame;
} // all '#rrggbb'
type ThemeMode = 'light' | 'dark';
```

## `renderPhysicalMenuPdf(input: PhysicalMenuPdfInput): Promise<Buffer>`

```ts
interface PhysicalMenuPdfInput {
  template: PdfTemplate;
  size: SizeInput;
  venue: { name: string; tagline?: string | null; logo?: PdfImage | null };
  sections: MenuPdfSection[]; // sections without items are skipped
  language: PhysicalMenuLanguage; // 'fr' | 'ar' (RTL) | 'fr_ar' (bilingual)
  priceFormat: PriceSlotFormat; // 'full' = DD,MMM   'short' = DD,M
  slotWidth: number; // dinar digits 1–3: computeSlotWidth(prices, format)
  fontPair?: PhysicalMenuFontPair; // cairo_inter (default) | tajawal_inter | amiri_playfair
  colorTheme?: string | MenuColorTheme | null; // venue theme colour; invalid/missing → default terracotta
  themeMode?: ThemeMode; // 'light' (paper background, default) | 'dark' (colour as background)
  logoPlacement?: PhysicalMenuLogoPlacement; // top_center (default) | top_left | none
  qr?: MenuQrInput; // default { mode: 'none' }
  showSlotNumbers?: boolean; // small number next to each slot, default true
  bleedMm?: number; // default 3 (PRINT_BLEED_MM)
  cropMarks?: boolean; // default true
  overflow?: 'paginate' | 'error'; // default 'paginate'
}
interface MenuPdfSection {
  name: LocalizedText;
  items: MenuPdfItem[];
}
interface MenuPdfItem {
  name: LocalizedText;
  description?: LocalizedText | null;
  slots?: MenuPdfSlot[]; // one per variant; default = one slot
}
interface MenuPdfSlot {
  label?: LocalizedText | null; // variant name ("Petit")
  slotIndex?: number; // printed as given (PhysicalMenuSlot.slotIndex); auto-numbered from 1 if omitted
}
type MenuQrInput =
  | { mode: 'venue'; url: string }
  | { mode: 'per_table'; tables: { label: string; zone?: string | null; url: string }[] }
  | { mode: 'none' };
```

Output:

- Page = trim + 2 × (bleed + 7 mm crop-mark area); background runs into the bleed; crop marks at the 4 corners; a
  5 pt technical line (venue, template, trim, bleed, tile size, page n/total) below the trim.
  `cropMarks: false` → page = trim + 2 × bleed.
- Every price row is a **slot**: one dashed frame per tile (exactly `layout.tileMm`), the fixed printed comma after
  the dinar digits, and the printed suffix (`DT`, or `د.ت` for `language: 'ar'`). No digits are printed.
- `tent_card`: the sheet is two faces (each `width × height/2`); the upper face is rotated 180° and a dashed fold
  mark is added. `per_table` QR: **one page per table** (table label + zone next to its QR). Caption =
  `PHYSICAL_MENU_QR_CAPTION` in the menu language(s).
- Page count = `sheets × (tables or 1)`. Content that does not fit continues on another sheet (`paginate`), or
  throws `PdfLayoutError` (`code: 'CONTENT_OVERFLOW' | 'SLOT_DOES_NOT_FIT'`) with `overflow: 'error'`.
- Text falls back between languages (`fr → en → ar`, `ar → fr → en`); long names shrink (to 60 %) then get an ellipsis.

`measureMenuLayout(input): MenuLayoutInfo` — same computation, no rendering:
`{ fits, sheets, pages, slotCount, columns, rowHeightMm, tileMm, trimMm }`. Use it server-side before "Approve proof".

`pickText(text, 'fr' | 'ar'): string` — the fallback rule above.

## `fitsTemplate(template, size, itemCount, sectionCount, options?): { fits: boolean; capacity: number }`

```ts
fitsTemplate(
  template: PdfTemplate,
  size: SizeInput,
  itemCount: number, // number of PRICE ROWS: an item with 3 variants counts 3
  sectionCount: number,
  options?: { priceFormat?: PriceSlotFormat; slotWidth?: number; showSlotNumbers?: boolean; hasQr?: boolean },
  // defaults: 'full', 2, true, layout.qr !== 'none'
): FitResult;
```

`capacity` = min(what geometrically fits at true tile size with this many sections, `layout.capacity` × area ratio
to the reference size). Pure and fast (no rendering) — safe to call on every keystroke of the order flow. It assumes
evenly filled sections; `measureMenuLayout` is the exact check for real content.

Other layout helpers: `resolveTileMm(template) → { width, height }`, `templateSizeMm(template, size)`,
`computeGeometry({ template, size, slot?, hasQr? }) → MenuGeometry`, `SECTION_UNITS` (a section title = 1.3 rows).

## `renderTileSheetPdf(input: TileSheetPdfInput): Promise<Buffer>`

```ts
interface TileSheetPdfInput {
  tileMm: { width: number; height: number }; // resolveTileMm(template)
  counts: TileCounts; // digitKit.total (needed + spares, all copies) — or a refill kit
  venueName?: string;
  sheetSize?: SizeInput; // press sheet, default 'A4'
  sheetOrientation?: 'portrait' | 'landscape';
  fontPair?: PhysicalMenuFontPair;
  colorTheme?: string | MenuColorTheme | null;
  themeMode?: ThemeMode;
  tileStyle?: { background?: string; color?: string }; // default: theme text colour face, contrasting digit
  cutLines?: boolean; // hairline around each tile, default true
  bleedMm?: number; // around the tile block, default 3
}
```

Tiles at true size, butted together (0…9 then blanks), 3 mm bleed around the block, cut ticks on all four sides,
`6` and `9` underlined. Pages = `ceil(total / perPage)`.
`tileSheetLayout(input) → { sheet, columns, rows, perPage, pages, totalTiles }`; throws `RangeError` when a tile does
not fit on the sheet.

## `renderInvoicePdf(input: InvoicePdfInput): Promise<Buffer>`

One A4 page in FR / AR / EN for a paid platform purchase: number, payment date and method, issuer and customer, lines in
millimes, optional refund. Plain inputs, used by `apps/web/src/server/billing/invoice.ts`.

## `renderSwapGuidePdf(input: SwapGuidePdfInput): Promise<Buffer>`

```ts
interface SwapGuidePdfInput {
  venueName: string;
  menuLabel?: string | null; // "Panneau mural A2 — commande #1042"
  locale?: Locale; // fr (default) | ar (RTL) | en — labels come from the shared `swapGuide.*` catalog
  priceFormat: PriceSlotFormat;
  slotWidth: number;
  slots: SwapGuidePdfSlot[]; // ALL slots of the menu; in-sync ones are skipped
  spareInventory: TileCounts; // spare tiles the venue still has
  generatedAt?: Date; // default now (printed as Africa/Tunis date)
  fontPair?: PhysicalMenuFontPair;
  colorTheme?: string | MenuColorTheme | null;
}
interface SwapGuidePdfSlot {
  slotIndex: number;
  itemName: string;
  variantLabel?: string | null;
  currentTiles: string; // PhysicalMenuSlot.currentTiles, e.g. "_4,500"
  newMillimes: number; // current digital price
  copies?: number;
}
```

A4. One row per out-of-sync slot: `#`, item (+ new price), tiles on the board → new tiles; changed positions are
highlighted (remove = dashed grey tile, add = inverted tile, readable in black & white). Slots that cannot be
updated by hand show "slot too small / reprint needed". Then: tiles needed, spares left after the swap, missing
tiles + "order a refill kit", and a "I updated the physical menu" checkbox. One page up to about 28 changed slots,
flows onto more pages beyond. `swapGuidePlan(input)` returns the underlying `planSwapGuide` result.

## `renderTableQrSheetPdf(input: TableQrSheetPdfInput): Promise<Buffer>`

```ts
interface TableQrSheetPdfInput {
  venue: { name: string; logo?: PdfImage | null };
  tables: { label: string; zone?: string | null; url: string }[];
  venueQr?: { url: string; label?: string } | null; // extra first card: general venue QR (no table)
  locale?: Locale; // caption language, default fr
  columns?: number; // 1–5, default 3
  rows?: number; // 1–7, default 4
  caption?: string | null; // default PHYSICAL_MENU_QR_CAPTION[locale]
  showBranding?: boolean; // small "Ordery" on each card, default true (pass false for paid plans)
  fontPair?: PhysicalMenuFontPair;
  colorTheme?: string | MenuColorTheme | null;
}
```

A4 portrait grid with dashed cut lines; each card: venue band (+ logo), vector QR, table label, zone, caption.
Pages = `ceil(cards / (columns × rows))`. `tableQrSheetLayout(input) → { columns, rows, perPage, cards, pages, cardMm }`.

## `qrSvg(url: string, options?): string`

```ts
qrSvg(url, {
  errorCorrection?: 'L' | 'M' | 'Q' | 'H', // default 'Q'
  margin?: number, // quiet zone in modules, default 4
  color?: string, // hex, default '#000000'
  background?: string | null, // hex or null (transparent), default '#ffffff'
  sizePx?: number, // adds width/height attributes; omitted = scalable
}): string; // '<svg xmlns=… viewBox="0 0 n n" shape-rendering="crispEdges">…<path …/></svg>'
```

Synchronous and deterministic. Serve it with `Content-Type: image/svg+xml` for the "individual SVG" downloads.
Also exported: `qrMatrix(text, ec?) → { size, isDark(row, col) }`, `qrPath(matrix, moduleSize?, offset?) → string`.

## `buildPartnerSpec(input: PartnerSpecInput): PartnerSpec`

```ts
interface PartnerSpecInput {
  orderId: string;
  venueName: string;
  template: PdfTemplate; // spec.template = template.code ?? template.format
  size: SizeInput;
  material: PhysicalMenuMaterial;
  quantity: number; // positive integer
  digitKit: DigitKit; // computeDigitKit(prices, format, spare, { copies: quantity })
  shippingAddress?: ShippingAddress | null;
  files?: { menuPdf?: string; tileSheetPdf?: string }; // defaults 'menu.pdf', 'tiles.pdf'
  bleedMm?: number; // default 3
}
```

Returns the JSON for the partner ZIP, validated with `partnerSpecSchema` (`@ordery/shared`): `size` label (`"A2"` or
`"600x900mm"`), oriented `sizeMm`, `bleedMm`, `material`, `quantity`, `priceFormat`, `slotWidth`, `slotCount`,
`tileMm`, `tileCounts` (= `digitKit.total`), `shippingAddress`, `files`. Synchronous. Throws `RangeError` on a bad
quantity and `ZodError` on an invalid address.

## Other exports

`resolveTheme(color?, mode?) → MenuColorTheme`, `DEFAULT_THEME_COLOR`; `FONT_PAIRS`, `DEFAULT_FONT_PAIR`,
`configureFonts`, `ensureFonts`, `resolveFontsDir`; `mm(valueMm) → pt`, `PT_PER_MM`, `resolveSizeMm(size, orientation?)`,
`sizeLabel(size)`, `printBox(trim, { bleedMm?, cropMarks? })`, `MARK_AREA_MM` (7).

## Typical proof flow (API side)

```ts
const prices = slots.map((s) => s.priceMillimes);
const slotWidth = computeSlotWidth(prices, priceFormat);
const digitKit = computeDigitKit(prices, priceFormat, spareKit, { copies: quantity });
const fit = fitsTemplate(template, size, prices.length, sections.length, {
  priceFormat,
  slotWidth,
});
const menuPdf = await renderPhysicalMenuPdf({
  template,
  size,
  venue,
  sections,
  language,
  priceFormat,
  slotWidth,
  qr,
});
const tilesPdf = await renderTileSheetPdf({
  tileMm: resolveTileMm(template),
  counts: digitKit.total,
  venueName,
});
const spec = buildPartnerSpec({
  orderId,
  venueName,
  template,
  size,
  material,
  quantity,
  digitKit,
  shippingAddress,
});
```

Timings on the dev machine: 50–500 ms per document (first call loads the fonts).

## Changes outside `packages/pdf`

None in other packages. Root: `pnpm-lock.yaml` updated by `pnpm install`.
