import type { ReactElement } from 'react';
import { Document, Page } from '@react-pdf/renderer';
import {
  APP_NAME,
  PHYSICAL_MENU_QR_CAPTION,
  currencySymbol,
  type PhysicalMenuFontPair,
  type PhysicalMenuLanguage,
  type PhysicalMenuLogoPlacement,
  type PriceSlotFormat,
} from '@ordery/shared';
import { fontSet, hasArabic, type FontSet } from './fonts';
import {
  SECTION_UNITS,
  buildBlocks,
  computeGeometry,
  planColumns,
  type LayoutBlock,
  type MenuGeometry,
  type PdfTemplate,
} from './layout';
import {
  CropMarks,
  PdfImageView,
  QrVector,
  SlotFrames,
  SlugLine,
  Text,
  View,
  h,
  renderPdf,
  type PdfImage,
  type Sty,
} from './primitives';
import { resolveTheme, type MenuColorTheme, type ThemeMode } from './theme';
import { mm, printBox, sizeLabel, type PrintBox, type SizeInput } from './units';

/** Translated text as stored in the DB (`{ fr, ar, en }`); missing languages fall back to the others. */
export interface LocalizedText {
  fr?: string | null;
  ar?: string | null;
  en?: string | null;
}

export interface MenuPdfSlot {
  /** Variant name ("Petit", "Grand"); omit for an item with a single price. */
  label?: LocalizedText | null;
  /** Number printed next to the slot (`PhysicalMenuSlot.slotIndex`). Auto-numbered from 1 when omitted. */
  slotIndex?: number;
}

export interface MenuPdfItem {
  name: LocalizedText;
  description?: LocalizedText | null;
  /** One price slot per variant. Default: a single slot. */
  slots?: MenuPdfSlot[];
}

export interface MenuPdfSection {
  name: LocalizedText;
  items: MenuPdfItem[];
}

export interface MenuPdfTable {
  /** "T12" */
  label: string;
  /** "Terrasse" */
  zone?: string | null;
  /** `https://<domain>/q/<qrToken>` */
  url: string;
}

export type MenuQrInput =
  | { mode: 'venue'; url: string }
  /** One page per table, each with its own numbered QR code (table stands). */
  | { mode: 'per_table'; tables: MenuPdfTable[] }
  | { mode: 'none' };

export interface PhysicalMenuPdfInput {
  template: PdfTemplate;
  /** Named size or `{ widthMm, heightMm }` for custom boards. */
  size: SizeInput;
  venue: { name: string; tagline?: string | null; logo?: PdfImage | null };
  sections: MenuPdfSection[];
  language: PhysicalMenuLanguage;
  priceFormat: PriceSlotFormat;
  /** Dinar digits of every slot (`computeSlotWidth` from `@ordery/shared`). */
  slotWidth: number;
  fontPair?: PhysicalMenuFontPair;
  /** Venue theme colour (`#rrggbb`) or a full theme. */
  colorTheme?: string | MenuColorTheme | null;
  themeMode?: ThemeMode;
  logoPlacement?: PhysicalMenuLogoPlacement;
  /** Default: `{ mode: 'none' }`. */
  qr?: MenuQrInput;
  /** Print the small slot number next to each slot (matches the Swap Guide). Default true. */
  showSlotNumbers?: boolean;
  /** Default 3 mm. */
  bleedMm?: number;
  /** Default true. */
  cropMarks?: boolean;
  /** Content that does not fit: `paginate` (default) continues on another sheet, `error` throws. */
  overflow?: 'paginate' | 'error';
}

export class PdfLayoutError extends Error {
  readonly code: 'CONTENT_OVERFLOW' | 'SLOT_DOES_NOT_FIT';
  constructor(code: 'CONTENT_OVERFLOW' | 'SLOT_DOES_NOT_FIT', message: string) {
    super(message);
    this.name = 'PdfLayoutError';
    this.code = code;
  }
}

type Side = 'fr' | 'ar';

function clean(value: string | null | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** Text for one side of the menu, falling back to the other languages. */
export function pickText(text: LocalizedText | null | undefined, side: Side): string {
  if (!text) return '';
  const order = side === 'ar' ? [text.ar, text.fr, text.en] : [text.fr, text.en, text.ar];
  for (const candidate of order) {
    const v = clean(candidate);
    if (v) return v;
  }
  return '';
}

interface PreparedMenu {
  geometry: MenuGeometry;
  blocks: LayoutBlock[];
  sections: MenuPdfSection[];
  numbers: Map<MenuPdfItem, number[]>;
  hasQr: boolean;
}

function prepare(input: PhysicalMenuPdfInput): PreparedMenu {
  const qr = input.qr ?? { mode: 'none' };
  const hasQr = qr.mode === 'venue' || (qr.mode === 'per_table' && qr.tables.length > 0);
  const geometry = computeGeometry({
    template: input.template,
    size: input.size,
    slot: {
      priceFormat: input.priceFormat,
      slotWidth: input.slotWidth,
      showSlotNumbers: input.showSlotNumbers ?? true,
    },
    hasQr,
  });
  const sections = input.sections.filter((s) => s.items.length > 0);
  const numbers = new Map<MenuPdfItem, number[]>();
  let next = 1;
  for (const section of sections) {
    for (const item of section.items) {
      const slots = item.slots && item.slots.length > 0 ? item.slots : [{}];
      numbers.set(
        item,
        slots.map((slot) => {
          const n = slot.slotIndex ?? next;
          next = Math.max(next, n) + 1;
          return n;
        }),
      );
    }
  }
  const blocks = buildBlocks(
    sections.map((s) => s.items.map((item) => numbers.get(item)?.length ?? 1)),
  );
  return { geometry, blocks, sections, numbers, hasQr };
}

export interface MenuLayoutInfo {
  /** Everything fits on one sheet. */
  fits: boolean;
  /** Sheets needed for the content (1 when it fits). */
  sheets: number;
  /** PDF pages: `sheets` × tables for per-table QR codes. */
  pages: number;
  /** Price rows (slots) on the menu. */
  slotCount: number;
  columns: number;
  rowHeightMm: number;
  tileMm: { width: number; height: number };
  trimMm: { width: number; height: number };
}

/** Exact layout result for real content (the renderer uses the same computation). */
export function measureMenuLayout(input: PhysicalMenuPdfInput): MenuLayoutInfo {
  const { geometry, blocks, numbers } = prepare(input);
  const plan = planColumns(blocks, geometry.columns, geometry.capacityUnits);
  const qr = input.qr ?? { mode: 'none' };
  const copies = qr.mode === 'per_table' ? Math.max(1, qr.tables.length) : 1;
  let slotCount = 0;
  for (const list of numbers.values()) slotCount += list.length;
  return {
    fits: plan.fits && geometry.slotFits,
    sheets: plan.sheets.length,
    pages: plan.sheets.length * copies,
    slotCount,
    columns: geometry.columns,
    rowHeightMm: rowHeight(geometry, plan.maxUnits),
    tileMm: geometry.tile,
    trimMm: geometry.trim,
  };
}

function longestName(sections: readonly MenuPdfSection[], side: Side): number {
  let longest = 0;
  for (const section of sections) {
    for (const item of section.items) {
      longest = Math.max(longest, pickText(item.name, side).length);
    }
  }
  return longest;
}

function rowHeight(geometry: MenuGeometry, maxUnits: number): number {
  if (maxUnits <= 0) return geometry.maxRowHeight;
  return Math.min(
    geometry.maxRowHeight,
    Math.max(geometry.minRowHeight, geometry.bodyHeight / maxUnits),
  );
}

// ── Drawing ──────────────────────────────────────────────────────────────────

interface DrawContext {
  input: PhysicalMenuPdfInput;
  geometry: MenuGeometry;
  theme: MenuColorTheme;
  fonts: FontSet;
  /** Row height in mm. */
  row: number;
  showDescriptions: boolean;
  rtl: boolean;
  bilingual: boolean;
  sections: MenuPdfSection[];
  /** Characters in the longest item name, per language side. */
  longestName: { fr: number; ar: number };
}

function textStyle(ctx: DrawContext, text: string, sizeMm: number, extra: Sty = {}): Sty {
  const arabic = hasArabic(text);
  return {
    fontFamily: ctx.fonts.for(text),
    fontSize: mm(sizeMm),
    // Arabic faces (Cairo, Amiri) have deep descenders: give their lines more room.
    lineHeight: arabic ? 1.45 : 1.2,
    color: ctx.theme.text,
    ...(arabic ? { direction: 'rtl' as const, textAlign: 'right' as const } : {}),
    ...extra,
  };
}

function line(
  ctx: DrawContext,
  key: string,
  text: string,
  sizeMm: number,
  extra: Sty = {},
): ReactElement {
  return h(
    Text,
    {
      key,
      style: textStyle(ctx, text, sizeMm, { maxLines: 1, textOverflow: 'ellipsis', ...extra }),
    },
    text,
  );
}

function Slot(ctx: DrawContext, key: string, slotNumber: number): ReactElement {
  const g = ctx.geometry;
  const suffixSide: Side = ctx.rtl ? 'ar' : 'fr';
  const suffix = currencySymbol(suffixSide);
  const frames = h(SlotFrames, {
    key: 'f',
    slotWidth: ctx.input.slotWidth,
    tiles: g.tilesPerSlot,
    tileWidth: mm(g.tile.width),
    tileHeight: mm(g.tile.height),
    tileGap: mm(g.tileGap),
    commaWidth: mm(g.commaWidth),
    color: ctx.theme.frame,
  });
  const suffixText = h(
    Text,
    {
      key: 's',
      style: {
        width: mm(g.suffixWidth + g.tileGap),
        fontFamily: ctx.fonts.for(suffix),
        fontWeight: 700,
        fontSize: mm(g.tile.height * 0.4),
        color: ctx.theme.frame,
        textAlign: ctx.rtl ? 'right' : 'left',
        paddingLeft: ctx.rtl ? 0 : mm(g.tileGap),
        paddingRight: ctx.rtl ? mm(g.tileGap) : 0,
      },
    },
    suffix,
  );
  const index =
    g.indexWidth > 0
      ? h(
          Text,
          {
            key: 'i',
            style: {
              width: mm(g.indexWidth),
              fontFamily: ctx.fonts.latin,
              fontSize: mm(Math.max(1.5, Math.min(g.indexWidth * 0.5, g.tile.height * 0.12))),
              color: ctx.theme.muted,
              textAlign: 'center',
            },
          },
          String(slotNumber),
        )
      : null;
  const parts: (ReactElement | null)[] = ctx.rtl
    ? [suffixText, frames, index]
    : [index, frames, suffixText];
  return h(
    View,
    { key, style: { flexDirection: 'row', alignItems: 'center', width: mm(g.slotWidth) } },
    ...parts.filter((p): p is ReactElement => p !== null),
  );
}

function ItemRow(
  ctx: DrawContext,
  key: string,
  item: MenuPdfItem,
  slotIndexInItem: number,
  slotNumber: number,
  box: { left: number; top: number },
): ReactElement {
  const g = ctx.geometry;
  const first = slotIndexInItem === 0;
  const slot = item.slots?.[slotIndexInItem];
  const gapWidth = g.tileGap * 2;
  const textWidth = Math.max(4, g.columnWidth - g.slotWidth - gapWidth);
  const baseSize = Math.min(ctx.row * (ctx.showDescriptions ? 0.34 : 0.42), g.tile.height * 0.5);
  const halfWidth = (textWidth - gapWidth) / 2;
  // Side by side only when each language gets room for about 14 characters; otherwise stack them.
  const stacked = ctx.bilingual && halfWidth < baseSize * 8;
  const hasDescription = ctx.showDescriptions && first && !stacked && Boolean(item.description);
  // One name size for the whole menu: shrink (down to 60 %) until the longest name fits its column.
  const stackedSize = Math.min(ctx.row * 0.3, g.tile.height * 0.45);
  const available = ctx.bilingual && !stacked ? halfWidth : textWidth;
  const wanted = stacked ? stackedSize : baseSize;
  const widest = Math.max(
    ctx.bilingual || !ctx.rtl ? ctx.longestName.fr * 0.54 : 0,
    ctx.bilingual || ctx.rtl ? ctx.longestName.ar * 0.47 : 0,
    1,
  );
  const nameSize = Math.max(wanted * 0.6, Math.min(wanted, available / widest));
  const descSize = nameSize * 0.6;
  const labelSize = nameSize * 0.72;

  const column = (side: Side, width: number, keyName: string): ReactElement => {
    const children: ReactElement[] = [];
    const name = first ? pickText(item.name, side) : '';
    if (name) children.push(line(ctx, 'n', name, nameSize, { fontWeight: 700 }));
    if (hasDescription) {
      const description = pickText(item.description, side);
      if (description)
        children.push(
          line(ctx, 'd', description, descSize, {
            color: ctx.theme.muted,
            // A second line when the row has room for it.
            maxLines: nameSize * 1.45 + descSize * 2.9 <= ctx.row * 0.94 ? 2 : 1,
          }),
        );
    }
    const label = pickText(slot?.label, side);
    if (label)
      children.push(
        line(ctx, 'l', label, first ? labelSize : nameSize * 0.85, {
          color: first ? ctx.theme.muted : ctx.theme.text,
        }),
      );
    return h(
      View,
      {
        key: keyName,
        style: {
          width: mm(width),
          justifyContent: 'center',
          height: mm(ctx.row),
          overflow: 'hidden',
        },
      },
      ...children,
    );
  };

  let textBlock: ReactElement[];
  if (!ctx.bilingual) {
    textBlock = [column(ctx.rtl ? 'ar' : 'fr', textWidth, 'a')];
  } else if (stacked) {
    const fr = first ? pickText(item.name, 'fr') : pickText(slot?.label, 'fr');
    const ar = first ? pickText(item.name, 'ar') : pickText(slot?.label, 'ar');
    const weight = first ? 700 : 400;
    const lines: ReactElement[] = [];
    if (fr) lines.push(line(ctx, 'fr', fr, nameSize, { fontWeight: weight }));
    if (ar && ar !== fr)
      lines.push(line(ctx, 'ar', ar, nameSize, { fontWeight: weight, textAlign: 'left' }));
    const label = first ? pickText(slot?.label, 'fr') : '';
    if (label) lines.push(line(ctx, 'l', label, labelSize, { color: ctx.theme.muted }));
    textBlock = [
      h(
        View,
        {
          key: 's',
          style: {
            width: mm(textWidth),
            justifyContent: 'center',
            height: mm(ctx.row),
            overflow: 'hidden',
          },
        },
        ...lines,
      ),
    ];
  } else {
    textBlock = [
      column('fr', halfWidth, 'fr'),
      h(View, { key: 'g', style: { width: mm(gapWidth) } }),
      column('ar', halfWidth, 'ar'),
    ];
  }
  const spacer = h(View, { key: 'sp', style: { width: mm(g.tileGap * 2) } });
  const slotEl = Slot(ctx, 'slot', slotNumber);
  const children = ctx.rtl ? [slotEl, spacer, ...textBlock] : [...textBlock, spacer, slotEl];
  return h(
    View,
    {
      key,
      style: {
        position: 'absolute',
        left: mm(box.left),
        top: mm(box.top),
        width: mm(g.columnWidth),
        height: mm(ctx.row),
        flexDirection: 'row',
        alignItems: 'center',
      },
    },
    ...children,
  );
}

function SectionTitle(
  ctx: DrawContext,
  key: string,
  section: MenuPdfSection,
  box: { left: number; top: number },
): ReactElement {
  const g = ctx.geometry;
  const height = ctx.row * SECTION_UNITS;
  const size = Math.min(ctx.row * 0.44, g.tile.height * 0.7);
  const style = { fontWeight: 700, color: ctx.theme.primary };
  const titles: ReactElement[] = [];
  if (ctx.bilingual) {
    const fr = pickText(section.name, 'fr');
    const ar = pickText(section.name, 'ar');
    const both = Boolean(ar) && ar !== fr;
    // One size per language for the whole menu: the longest title decides (down to 55 %), so every
    // section keeps both languages on one line and all titles match.
    const fitSize = (side: Side, max: number, emPerChar: number): number => {
      const longest = ctx.sections.reduce((n, s) => Math.max(n, pickText(s.name, side).length), 1);
      return Math.max(
        max * 0.55,
        Math.min(max, (g.columnWidth - g.tileGap * 2) / 2 / (longest * emPerChar)),
      );
    };
    const half = mm((g.columnWidth - g.tileGap * 2) / 2);
    titles.push(
      h(
        View,
        { key: 'fr', style: both ? { width: half } : { flex: 1 } },
        line(ctx, 't', fr.toUpperCase(), both ? fitSize('fr', size, 0.72) : size, style),
      ),
    );
    if (both)
      titles.push(
        h(View, { key: 'g', style: { width: mm(g.tileGap * 2) } }),
        h(
          View,
          { key: 'ar', style: { width: half } },
          line(ctx, 't', ar, fitSize('ar', size, 0.5), style),
        ),
      );
  } else {
    const text = pickText(section.name, ctx.rtl ? 'ar' : 'fr');
    titles.push(
      h(
        View,
        { key: 'a', style: { flex: 1 } },
        line(ctx, 't', hasArabic(text) ? text : text.toUpperCase(), size, {
          ...style,
          ...(ctx.rtl && !hasArabic(text) ? { textAlign: 'right' } : {}),
        }),
      ),
    );
  }
  return h(
    View,
    {
      key,
      style: {
        position: 'absolute',
        left: mm(box.left),
        top: mm(box.top),
        width: mm(g.columnWidth),
        height: mm(height),
        justifyContent: 'flex-end',
        paddingBottom: mm(ctx.row * 0.12),
      },
    },
    h(View, { style: { flexDirection: 'row', alignItems: 'flex-end' } }, ...titles),
    h(View, {
      style: {
        height: Math.max(0.5, mm(ctx.row * 0.035)),
        backgroundColor: ctx.theme.primary,
        marginTop: mm(ctx.row * 0.06),
      },
    }),
  );
}

function Header(ctx: DrawContext): ReactElement {
  const g = ctx.geometry;
  const { venue } = ctx.input;
  const placement: PhysicalMenuLogoPlacement = ctx.input.logoPlacement ?? 'top_center';
  const logo = placement !== 'none' && venue.logo ? venue.logo : null;
  const inner = g.panel.width - 2 * g.margin;
  const hgt = g.headerHeight;
  const tagline = clean(venue.tagline);
  const centered = placement !== 'top_left' || !logo;
  const logoSize = logo ? (centered ? hgt * 0.5 : hgt * 0.82) : 0;
  const textHeight = centered ? hgt - logoSize : hgt;
  const nameSize = Math.min(textHeight * (tagline ? 0.42 : 0.56), inner * 0.11);
  const align = centered ? 'center' : ctx.rtl ? 'right' : 'left';

  const texts: ReactElement[] = [
    h(
      Text,
      {
        key: 'n',
        style: {
          ...textStyle(ctx, venue.name, nameSize, { fontWeight: 700, color: ctx.theme.primary }),
          textAlign: align,
          maxLines: 1,
          textOverflow: 'ellipsis',
        },
      },
      venue.name,
    ),
  ];
  if (tagline)
    texts.push(
      h(
        Text,
        {
          key: 't',
          style: {
            ...textStyle(ctx, tagline, nameSize * 0.42, { color: ctx.theme.muted }),
            textAlign: align,
            maxLines: 1,
            textOverflow: 'ellipsis',
          },
        },
        tagline,
      ),
    );
  const textBlock = h(
    View,
    { key: 'tx', style: { flex: centered ? undefined : 1, justifyContent: 'center' } },
    ...texts,
  );
  const logoEl = logo
    ? h(
        View,
        {
          key: 'lg',
          style: {
            width: mm(logoSize),
            height: mm(logoSize),
            alignSelf: 'center',
            marginRight: centered || ctx.rtl ? 0 : mm(g.gap),
            marginLeft: !centered && ctx.rtl ? mm(g.gap) : 0,
          },
        },
        h(PdfImageView, { src: logo, width: mm(logoSize), height: mm(logoSize) }),
      )
    : null;
  const children = ([logoEl, textBlock] as (ReactElement | null)[]).filter(
    (c): c is ReactElement => c !== null,
  );
  return h(
    View,
    {
      key: 'header',
      style: {
        position: 'absolute',
        left: mm(g.margin),
        top: mm(g.margin),
        width: mm(inner),
        height: mm(hgt),
        flexDirection: centered ? 'column' : ctx.rtl ? 'row-reverse' : 'row',
        justifyContent: 'center',
        borderBottomWidth: Math.max(0.6, mm(hgt * 0.012)),
        borderBottomColor: ctx.theme.primary,
        borderBottomStyle: 'solid',
        paddingBottom: mm(hgt * 0.06),
      },
    },
    ...children,
  );
}

function Footer(
  ctx: DrawContext,
  qr: { url: string; table?: MenuPdfTable } | null,
): ReactElement | null {
  const g = ctx.geometry;
  if (!qr || g.footerHeight <= 0) return null;
  const inner = g.panel.width - 2 * g.margin;
  const captionSize = Math.max(1.9, Math.min(g.qrSize * 0.13, inner * 0.035));
  const captions: ReactElement[] = [];
  if (qr.table) {
    captions.push(
      h(
        Text,
        {
          key: 'tl',
          style: {
            ...textStyle(ctx, qr.table.label, captionSize * 2.1, {
              fontWeight: 700,
              color: ctx.theme.primary,
            }),
            maxLines: 1,
          },
        },
        qr.table.label,
      ),
    );
    const zone = clean(qr.table.zone);
    if (zone)
      captions.push(
        h(
          Text,
          {
            key: 'tz',
            style: {
              ...textStyle(ctx, zone, captionSize, { color: ctx.theme.muted }),
              maxLines: 1,
            },
          },
          zone,
        ),
      );
  }
  const sides: Side[] = ctx.bilingual ? ['fr', 'ar'] : [ctx.rtl ? 'ar' : 'fr'];
  for (const side of sides) {
    const caption = PHYSICAL_MENU_QR_CAPTION[side];
    captions.push(
      h(
        Text,
        {
          key: `c-${side}`,
          style: {
            ...textStyle(ctx, caption, captionSize, { color: ctx.theme.text }),
            maxLines: 2,
          },
        },
        caption,
      ),
    );
  }
  const qrEl = h(QrVector, { key: 'qr', value: qr.url, size: mm(g.qrSize) });
  const captionBlock = h(
    View,
    {
      key: 'cap',
      style: {
        width: mm(Math.max(10, Math.min(inner - g.qrSize - g.gap, g.qrSize * 3.2))),
        justifyContent: 'center',
        marginLeft: ctx.rtl ? 0 : mm(g.gap),
        marginRight: ctx.rtl ? mm(g.gap) : 0,
      },
    },
    ...captions,
  );
  return h(
    View,
    {
      key: 'footer',
      style: {
        position: 'absolute',
        left: mm(g.margin),
        top: mm(g.panel.height - g.margin - g.footerHeight),
        width: mm(inner),
        height: mm(g.footerHeight),
        flexDirection: ctx.rtl ? 'row-reverse' : 'row',
        justifyContent: 'center',
        alignItems: 'center',
      },
    },
    qrEl,
    captionBlock,
  );
}

function Body(ctx: DrawContext, prepared: PreparedMenu, columns: LayoutBlock[][]): ReactElement[] {
  const g = ctx.geometry;
  const out: ReactElement[] = [];
  columns.forEach((column, c) => {
    // RTL menus read from the right-hand column.
    const visual = ctx.rtl ? g.columns - 1 - c : c;
    const left = g.margin + visual * (g.columnWidth + g.columnGap);
    let top = g.bodyTop;
    column.forEach((block, b) => {
      const section = prepared.sections[block.sectionIndex];
      if (!section) return;
      if (block.kind === 'section') {
        out.push(SectionTitle(ctx, `s-${c}-${b}`, section, { left, top }));
        top += ctx.row * SECTION_UNITS;
        return;
      }
      const item = section.items[block.itemIndex];
      if (!item) return;
      const numbers = prepared.numbers.get(item) ?? [0];
      numbers.forEach((n, i) => {
        out.push(ItemRow(ctx, `i-${c}-${b}-${i}`, item, i, n, { left, top }));
        top += ctx.row;
      });
    });
  });
  return out;
}

function Panel(
  ctx: DrawContext,
  prepared: PreparedMenu,
  columns: LayoutBlock[][],
  qr: { url: string; table?: MenuPdfTable } | null,
  key: string,
  top: number,
  rotated: boolean,
): ReactElement {
  const g = ctx.geometry;
  const footer = Footer(ctx, qr);
  return h(
    View,
    {
      key,
      style: {
        position: 'absolute',
        left: 0,
        top: mm(top),
        width: mm(g.panel.width),
        height: mm(g.panel.height),
        ...(rotated ? { transform: 'rotate(180deg)' } : {}),
      },
    },
    Header(ctx),
    ...Body(ctx, prepared, columns),
    ...(footer ? [footer] : []),
  );
}

function MenuPage(
  ctx: DrawContext,
  prepared: PreparedMenu,
  box: PrintBox,
  columns: LayoutBlock[][],
  qr: { url: string; table?: MenuPdfTable } | null,
  key: string,
  slug: string,
): ReactElement {
  const g = ctx.geometry;
  const cropMarks = ctx.input.cropMarks !== false;
  const panels: ReactElement[] =
    g.panels === 2
      ? [
          // Tent card: the upper face is upside down so both faces read correctly once folded.
          Panel(ctx, prepared, columns, qr, 'p-top', 0, true),
          Panel(ctx, prepared, columns, qr, 'p-bottom', g.panel.height, false),
        ]
      : [Panel(ctx, prepared, columns, qr, 'p', 0, false)];
  return h(
    Page,
    { key, size: [box.pageWidthPt, box.pageHeightPt], style: { backgroundColor: '#ffffff' } },
    // Background runs into the bleed.
    h(View, {
      style: {
        position: 'absolute',
        left: mm(box.slugMm - box.bleedMm),
        top: mm(box.slugMm - box.bleedMm),
        width: mm(box.trim.width + 2 * box.bleedMm),
        height: mm(box.trim.height + 2 * box.bleedMm),
        backgroundColor: ctx.theme.background,
      },
    }),
    h(
      View,
      {
        style: {
          position: 'absolute',
          left: mm(box.slugMm),
          top: mm(box.slugMm),
          width: mm(box.trim.width),
          height: mm(box.trim.height),
        },
      },
      ...panels,
    ),
    ...(cropMarks
      ? [
          h(CropMarks, { box, foldAtMm: g.panels === 2 ? [g.panel.height] : [] }),
          h(SlugLine, { box, text: slug, fontFamily: ctx.fonts.latin }),
        ]
      : []),
  );
}

/**
 * Print-ready vector PDF of a physical menu. Every price is an empty slot of dashed tile frames
 * (true tile size) with the printed comma and currency suffix. Returns the PDF bytes.
 */
export async function renderPhysicalMenuPdf(input: PhysicalMenuPdfInput): Promise<Buffer> {
  const prepared = prepare(input);
  const { geometry } = prepared;
  const plan = planColumns(prepared.blocks, geometry.columns, geometry.capacityUnits);
  if (input.overflow === 'error') {
    if (!geometry.slotFits)
      throw new PdfLayoutError(
        'SLOT_DOES_NOT_FIT',
        'the price slot is wider than the printable area of this template size',
      );
    if (!plan.fits)
      throw new PdfLayoutError(
        'CONTENT_OVERFLOW',
        `the menu needs ${plan.sheets.length} sheets at this size; remove items or choose a bigger size`,
      );
  }
  const box = printBox(geometry.trim, { bleedMm: input.bleedMm, cropMarks: input.cropMarks });
  const bilingual = input.language === 'fr_ar';
  const ctx: DrawContext = {
    input,
    geometry,
    theme: resolveTheme(input.colorTheme, input.themeMode ?? 'light'),
    fonts: fontSet(input.fontPair),
    row: rowHeight(geometry, plan.maxUnits),
    showDescriptions:
      (input.template.layout.showDescriptions ?? true) &&
      prepared.sections.some((s) => s.items.some((i) => Boolean(i.description))),
    rtl: input.language === 'ar',
    bilingual,
    sections: prepared.sections,
    longestName: {
      fr: longestName(prepared.sections, 'fr'),
      ar: longestName(prepared.sections, 'ar'),
    },
  };

  const qrInput = input.qr ?? { mode: 'none' };
  const targets: ({ url: string; table?: MenuPdfTable } | null)[] =
    qrInput.mode === 'venue'
      ? [{ url: qrInput.url }]
      : qrInput.mode === 'per_table' && qrInput.tables.length > 0
        ? qrInput.tables.map((table) => ({ url: table.url, table }))
        : [null];

  const total = targets.length * plan.sheets.length;
  const describe = `${APP_NAME} · ${input.venue.name} · ${input.template.code ?? input.template.format} ${sizeLabel(input.size)} · trim ${Math.round(geometry.trim.width)}×${Math.round(geometry.trim.height)} mm · bleed ${box.bleedMm} mm · tile ${geometry.tile.width}×${geometry.tile.height} mm`;
  const pages: ReactElement[] = [];
  targets.forEach((target, t) => {
    plan.sheets.forEach((columns, s) => {
      const n = pages.length + 1;
      const table = target?.table ? ` · ${target.table.label}` : '';
      pages.push(
        MenuPage(
          ctx,
          prepared,
          box,
          columns,
          target,
          `page-${t}-${s}`,
          `${describe}${table} · ${n}/${total}`,
        ),
      );
    });
  });

  return renderPdf(
    h(
      Document,
      {
        title: `${input.venue.name} — menu`,
        author: APP_NAME,
        creator: APP_NAME,
        producer: `${APP_NAME} (@react-pdf/renderer)`,
        subject: 'Physical menu print file',
      },
      ...pages,
    ),
  );
}
