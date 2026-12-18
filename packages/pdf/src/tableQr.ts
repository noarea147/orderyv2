import type { ReactElement } from 'react';
import { Document, Page } from '@react-pdf/renderer';
import {
  APP_NAME,
  PAPER_SIZES_MM,
  PHYSICAL_MENU_QR_CAPTION,
  translate,
  type Locale,
  type PhysicalMenuFontPair,
} from '@ordery/shared';
import { fontSet, hasArabic } from './fonts';
import {
  PdfImageView,
  QrVector,
  Text,
  View,
  h,
  renderPdf,
  type PdfImage,
  type Sty,
} from './primitives';
import { resolveTheme, type MenuColorTheme } from './theme';
import { clamp, mm } from './units';

export interface TableQrEntry {
  /** "T12" */
  label: string;
  /** "Terrasse" */
  zone?: string | null;
  /** `https://<domain>/q/<qrToken>` */
  url: string;
}

export interface TableQrSheetPdfInput {
  venue: { name: string; logo?: PdfImage | null };
  tables: TableQrEntry[];
  /** Adds a first card with the general venue QR code (no table). */
  venueQr?: { url: string; label?: string } | null;
  locale?: Locale;
  /** Cards per row (1–5). Default 3. */
  columns?: number;
  /** Cards per column (1–7). Default 4. */
  rows?: number;
  /** Text under the QR code. Default: "Scan for photos, live prices & ordering" in `locale`. */
  caption?: string | null;
  /** Small "Ordery" mark on each card (free-plan branding). Default true. */
  showBranding?: boolean;
  fontPair?: PhysicalMenuFontPair;
  colorTheme?: string | MenuColorTheme | null;
}

const MARGIN_MM = 10;

export interface TableQrSheetLayout {
  columns: number;
  rows: number;
  perPage: number;
  cards: number;
  pages: number;
  cardMm: { width: number; height: number };
}

export function tableQrSheetLayout(
  input: Pick<TableQrSheetPdfInput, 'tables' | 'venueQr' | 'columns' | 'rows'>,
): TableQrSheetLayout {
  const columns = clamp(Math.floor(input.columns ?? 3), 1, 5);
  const rows = clamp(Math.floor(input.rows ?? 4), 1, 7);
  const cards = input.tables.length + (input.venueQr ? 1 : 0);
  const perPage = columns * rows;
  return {
    columns,
    rows,
    perPage,
    cards,
    pages: Math.max(1, Math.ceil(cards / perPage)),
    cardMm: {
      width: (PAPER_SIZES_MM.A4.width - 2 * MARGIN_MM) / columns,
      height: (PAPER_SIZES_MM.A4.height - 2 * MARGIN_MM) / rows,
    },
  };
}

/**
 * Print-ready A4 sheets of table QR codes: one card per table (venue band, vector QR, table label,
 * zone, caption) with dashed cut lines.
 */
export async function renderTableQrSheetPdf(input: TableQrSheetPdfInput): Promise<Buffer> {
  const locale: Locale = input.locale ?? 'fr';
  const layout = tableQrSheetLayout(input);
  const fonts = fontSet(input.fontPair);
  const theme = resolveTheme(input.colorTheme);
  const caption = input.caption?.trim() || PHYSICAL_MENU_QR_CAPTION[locale];
  const showBranding = input.showBranding !== false;

  const cards: TableQrEntry[] = [
    ...(input.venueQr
      ? [
          {
            label: input.venueQr.label ?? translate(locale, 'dashboard.tables.venueQr'),
            zone: null,
            url: input.venueQr.url,
          },
        ]
      : []),
    ...input.tables,
  ];

  const cw = layout.cardMm.width;
  const ch = layout.cardMm.height;
  const band = clamp(ch * 0.13, 6, 16);
  const pad = clamp(cw * 0.06, 2, 6);
  const qrSize = Math.max(12, Math.min(cw - 2 * pad - 4, ch * 0.5));
  const labelSize = clamp(ch * 0.11, 4, 13);
  const smallSize = clamp(ch * 0.038, 1.9, 3.4);

  const text = (key: string, value: string, sizeMm: number, extra: Sty = {}): ReactElement =>
    h(
      Text,
      {
        key,
        style: {
          fontFamily: fonts.for(value),
          fontSize: mm(sizeMm),
          textAlign: 'center',
          color: theme.text,
          ...(hasArabic(value) ? { direction: 'rtl' as const } : {}),
          ...extra,
        },
      },
      value,
    );

  const card = (entry: TableQrEntry, index: number): ReactElement => {
    const col = index % layout.columns;
    const row = Math.floor(index / layout.columns);
    const zone = entry.zone?.trim();
    const bandChildren: ReactElement[] = [];
    if (input.venue.logo)
      bandChildren.push(
        h(
          View,
          { key: 'logo', style: { marginRight: mm(1.5) } },
          h(PdfImageView, { src: input.venue.logo, width: mm(band * 0.7), height: mm(band * 0.7) }),
        ),
      );
    bandChildren.push(
      text('venue', input.venue.name, clamp(band * 0.4, 2.2, 5), {
        fontWeight: 700,
        color: theme.onPrimary,
        maxLines: 1,
        textOverflow: 'ellipsis',
        maxWidth: mm(cw - 2 * pad - (input.venue.logo ? band : 0)),
      }),
    );
    return h(
      View,
      {
        key: `card-${index}`,
        style: {
          position: 'absolute',
          left: mm(MARGIN_MM + col * cw),
          top: mm(MARGIN_MM + row * ch),
          width: mm(cw),
          height: mm(ch),
          borderWidth: 0.5,
          borderColor: '#999999',
          borderStyle: 'dashed',
          alignItems: 'center',
        },
      },
      h(
        View,
        {
          style: {
            width: mm(cw - 2 * pad),
            height: mm(band),
            marginTop: mm(pad),
            backgroundColor: theme.primary,
            borderRadius: mm(1),
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
          },
        },
        ...bandChildren,
      ),
      h(
        View,
        { style: { flex: 1, justifyContent: 'center', alignItems: 'center' } },
        h(QrVector, { value: entry.url, size: mm(qrSize), margin: 2 }),
        text(
          'label',
          entry.label,
          Math.min(labelSize, (cw - 2 * pad) / (entry.label.length * 0.62)),
          {
            fontWeight: 700,
            color: theme.primary,
            lineHeight: 1.2,
            marginTop: mm(1),
            maxLines: 1,
          },
        ),
        ...(zone
          ? [
              text('zone', zone, smallSize * 1.25, {
                color: theme.muted,
                maxLines: 1,
                marginTop: mm(0.8),
              }),
            ]
          : []),
      ),
      h(
        View,
        { style: { width: mm(cw - 2 * pad), marginBottom: mm(pad * 0.8) } },
        text('caption', caption, smallSize, { maxLines: 2 }),
        ...(showBranding
          ? [text('brand', APP_NAME, smallSize * 0.85, { color: theme.muted, marginTop: 1 })]
          : []),
      ),
    );
  };

  const pages: ReactElement[] = [];
  for (let p = 0; p < layout.pages; p += 1) {
    const slice = cards.slice(p * layout.perPage, (p + 1) * layout.perPage);
    pages.push(
      h(
        Page,
        { key: `p${p}`, size: 'A4', style: { backgroundColor: '#ffffff' } },
        ...slice.map((entry, i) => card(entry, i)),
      ),
    );
  }

  return renderPdf(
    h(
      Document,
      {
        title: `${input.venue.name} — QR codes`,
        author: APP_NAME,
        creator: APP_NAME,
        subject: 'Table QR codes',
      },
      ...pages,
    ),
  );
}
