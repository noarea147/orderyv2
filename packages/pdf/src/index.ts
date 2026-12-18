/**
 * @ordery/pdf — print-ready PDFs for the physical menu shop and table QR codes.
 * Node only (uses the file system for fonts). No database access: plain inputs in, PDF bytes out.
 */
export {
  renderPhysicalMenuPdf,
  measureMenuLayout,
  pickText,
  PdfLayoutError,
  type PhysicalMenuPdfInput,
  type MenuPdfSection,
  type MenuPdfItem,
  type MenuPdfSlot,
  type MenuPdfTable,
  type MenuQrInput,
  type MenuLayoutInfo,
  type LocalizedText,
} from './menu';
export {
  renderTileSheetPdf,
  tileSheetLayout,
  type TileSheetPdfInput,
  type TileSheetLayout,
} from './tileSheet';
export {
  renderSwapGuidePdf,
  swapGuidePlan,
  type SwapGuidePdfInput,
  type SwapGuidePdfSlot,
} from './swapGuide';
export { renderInvoicePdf, type InvoicePdfInput, type InvoiceParty } from './invoice';
export {
  renderTableQrSheetPdf,
  tableQrSheetLayout,
  type TableQrSheetPdfInput,
  type TableQrSheetLayout,
  type TableQrEntry,
} from './tableQr';
export { buildPartnerSpec, tilesPerSlot, type PartnerSpecInput } from './partnerSpec';
export {
  fitsTemplate,
  computeGeometry,
  resolveTileMm,
  templateSizeMm,
  SECTION_UNITS,
  DEFAULT_SLOT_SPEC,
  type PdfTemplate,
  type PdfTemplateLayout,
  type FitResult,
  type FitOptions,
  type SlotSpec,
  type MenuGeometry,
} from './layout';
export {
  qrSvg,
  qrMatrix,
  qrPath,
  type QrSvgOptions,
  type QrMatrix,
  type QrErrorCorrection,
} from './qr';
export { resolveTheme, DEFAULT_THEME_COLOR, type MenuColorTheme, type ThemeMode } from './theme';
export {
  configureFonts,
  ensureFonts,
  resolveFontsDir,
  FONT_PAIRS,
  DEFAULT_FONT_PAIR,
} from './fonts';
export {
  mm,
  resolveSizeMm,
  sizeLabel,
  printBox,
  PT_PER_MM,
  MARK_AREA_MM,
  type SizeInput,
  type SizeMm,
  type PrintBox,
} from './units';
export type { PdfImage } from './primitives';
