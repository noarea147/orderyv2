# Decisions — `@ordery/pdf`

- **Fonts come from the `@expo-google-fonts/*` npm packages**, not Google's GitHub repo: Google ships Cairo, Inter
  and Playfair Display only as variable fonts, which react-pdf (fontkit) embeds at the default weight only. The Expo
  packages carry static, full-glyph TTFs per weight. Regular + Bold of Cairo, Tajawal, Amiri, Inter and Playfair
  Display are copied into `packages/pdf/fonts` (≈ 2.2 MB, all SIL OFL 1.1, licence in `fonts/OFL-<Family>.txt`) and committed,
  so rendering never needs the network. `pnpm --filter @ordery/pdf fonts:copy` refreshes them.
- **Font pairs follow the shared constant** `PHYSICAL_MENU_FONT_PAIRS`: `cairo_inter`, `tajawal_inter`,
  `amiri_playfair` (Arabic face + Latin face). A string is drawn with the Arabic face as soon as it contains an
  Arabic letter (those faces also contain Latin glyphs and digits), otherwise with the Latin face.
- **Arabic shaping and bidi are react-pdf 4's own** (fontkit GSUB shaping + bidi-js). Arabic text gets
  `direction: 'rtl'`, right alignment and a taller line height (1.45) because Cairo and Amiri have deep descenders.
  Verified by rasterising the samples. For `language: 'ar'` the whole layout mirrors: columns fill right to left,
  the slot sits on the left of the name, the suffix `د.ت` sits left of the frames. Digits inside a slot always read
  left to right.
- **No JSX**: components are written with `createElement`, so the package needs no JSX compiler setting from its
  consumers (it is consumed as TypeScript source by Next.js and Vitest).
- **Tile size is constant across paper sizes.** `layout.tileMm` is the physical tile of the template; an A1 board
  uses the same tiles as the A2 one and therefore holds more rows. This keeps one tile product per template (refill
  kits always match) and makes "capacity at the reference size" scale with area.
- **Reference size** for `layout.capacity` = the first non-custom entry of `template.sizes` (fallback: A2 wall board,
  A5 stand / tent card, A6 sticker).
- **`fitsTemplate` capacity = min(geometry, declared capacity × area ratio).** The geometric part runs the real
  column packer on evenly filled sections, so the indicator cannot promise more than the renderer can place.
  `itemCount` counts price rows (one per variant), because each variant is a slot row on the board.
- **Rows have one height per document**, between `tile height + gap` and about 1.9 × tile height: the layout stretches
  to fill the sheet when there are few items and compresses to the tile height when there are many. A section title
  costs 1.3 rows and is never left alone at the bottom of a column.
- **Content that does not fit paginates by default** (a second board / card) instead of throwing, so a proof can
  always be produced; `overflow: 'error'` and `measureMenuLayout()` are there for the order flow to block it.
- **Slot numbers are printed** next to each slot (small, muted) so the Swap Guide's "slot 12" can be found on the
  board. Can be turned off with `showSlotNumbers: false`.
- **The frame's dash is centred on the tile edge** and the frame rectangle is exactly `tileMm`; neighbouring frames
  are separated by a small gap (7 % of the tile width, min 0.6 mm) as mounting tolerance. The comma is a vector shape,
  not a glyph, so it is identical in every font pair.
- **Bleed and marks**: media box = trim + 2 × (3 mm bleed + 7 mm mark area); marks start at the bleed edge. react-pdf
  cannot write `TrimBox` / `BleedBox` entries, so the trim is communicated by the crop marks and the technical line
  under the page (and by `sizeMm` / `bleedMm` in the partner spec).
- **Tent card** = one sheet with two faces; the upper face is rotated 180° so both sides read upright once folded.
  The declared size is the flat sheet (A5 → two A6 landscape faces).
- **Table stands** get one page per table (same menu, own QR + table label). The digit kit for them should be
  computed with `copies = number of stands`.
- **Bilingual rows** show French and Arabic side by side when each half has room for about 14 characters, otherwise
  stacked (French over Arabic) without descriptions. Section titles and item names use one size per document, shrunk
  (to 55 % / 60 %) to fit the longest one, then ellipsised.
- **Tile sheet**: tiles are butted together with a shared cut line (fewer cuts, no waste), the block has a 3 mm
  bleed, and cut ticks sit outside it on all four sides. `6` and `9` carry an underline so they are not mounted
  upside down. Default sheet is A4 so any print shop — or the owner's own printer for a paper test — can output it.
- **Swap Guide highlighting works without colour** (dashed grey = take off, inverted = put on) because staff copies
  are usually printed on a black-and-white office printer. Its labels reuse the shared `swapGuide.*` i18n keys;
  the diff itself is `planSwapGuide` from `@ordery/shared`.
- **QR codes**: `qrcode` is used only for the module matrix; the path is built here (horizontal runs merged) and
  drawn as one vector path in PDFs and in `qrSvg`. Error correction `Q` by default (print wear, lamination glare).
- **A full-page SVG is made 1 pt shorter than the page**: react-pdf moves an element that is exactly as tall as the
  page (after float rounding) to a new page, which silently doubled the page count.
- **Images are PNG/JPEG only** (react-pdf limitation); callers convert WebP logos with sharp. Documented in the contract.
- **Font lookup has an env override** (`ORDERY_PDF_FONTS_DIR`) because a bundler can move the module away from the
  `fonts/` folder; the default lookup also checks `node_modules/@ordery/pdf/fonts` from the working directory upward.
- **`react` is a direct dependency** (`^19`) since `@react-pdf/renderer` 4.x needs it as a peer and the package
  must work in plain Node (tests, scripts) without the web app.
