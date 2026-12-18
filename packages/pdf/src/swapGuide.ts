import type { ReactElement } from 'react';
import { Document, Page, Path, Svg } from '@react-pdf/renderer';
import {
  APP_NAME,
  BLANK_TILE,
  TILE_CHARS,
  TILE_COMMA,
  formatTND,
  planSwapGuide,
  toLocalDate,
  totalTiles,
  translate,
  type Locale,
  type PhysicalMenuFontPair,
  type PriceSlotFormat,
  type SwapPlan,
  type SwapSlotInput,
  type TileChar,
  type TileCounts,
} from '@ordery/shared';
import { fontSet, hasArabic, type FontSet } from './fonts';
import { Text, View, h, renderPdf, type Sty } from './primitives';
import { resolveTheme, type MenuColorTheme } from './theme';
import { clamp, mm } from './units';

export interface SwapGuidePdfSlot {
  /** Number printed next to the slot on the physical menu. */
  slotIndex: number;
  itemName: string;
  variantLabel?: string | null;
  /** Tiles currently on the board (`PhysicalMenuSlot.currentTiles`), e.g. `"_4,500"`. */
  currentTiles: string;
  /** Current digital price in millimes. */
  newMillimes: number;
  /** Physical copies of this slot (e.g. one per table stand). Default 1. */
  copies?: number;
}

export interface SwapGuidePdfInput {
  venueName: string;
  /** e.g. "Panneau mural A2 — commande #1042". */
  menuLabel?: string | null;
  locale?: Locale;
  priceFormat: PriceSlotFormat;
  /** Dinar digits of the slots. */
  slotWidth: number;
  /** All slots of the menu; slots already in sync are skipped. */
  slots: SwapGuidePdfSlot[];
  /** Spare tiles the venue still has. */
  spareInventory: TileCounts;
  generatedAt?: Date;
  fontPair?: PhysicalMenuFontPair;
  colorTheme?: string | MenuColorTheme | null;
}

type GuideSlot = SwapSlotInput & { source: SwapGuidePdfSlot };

/** The shared Swap Guide plan for this input (same data the PDF shows). */
export function swapGuidePlan(input: SwapGuidePdfInput): SwapPlan<GuideSlot> {
  const slots: GuideSlot[] = input.slots.map((source) => ({
    slotId: String(source.slotIndex),
    currentTiles: source.currentTiles,
    newMillimes: source.newMillimes,
    copies: source.copies,
    source,
  }));
  return planSwapGuide(slots, input.priceFormat, input.slotWidth, input.spareInventory);
}

interface Ctx {
  fonts: FontSet;
  theme: MenuColorTheme;
  locale: Locale;
  rtl: boolean;
}

const INK = '#111111';
const MUTED = '#666666';
const RULE = '#bbbbbb';

function txt(ctx: Ctx, key: string, text: string, sizePt: number, extra: Sty = {}): ReactElement {
  const arabic = hasArabic(text);
  return h(
    Text,
    {
      key,
      style: {
        fontFamily: ctx.fonts.for(text),
        fontSize: sizePt,
        color: INK,
        textAlign: ctx.rtl ? 'right' : 'left',
        ...(arabic ? { direction: 'rtl' as const } : {}),
        ...extra,
      },
    },
    text,
  );
}

/** Vector arrow (tiles always read left → right, also on the Arabic guide). */
function Arrow(key: string, sizePt: number): ReactElement {
  return h(
    Svg,
    { key, width: sizePt, height: sizePt * 0.6, viewBox: '0 0 20 12' },
    h(Path, { d: 'M0 4.6h12.5V0L20 6l-7.5 6V7.4H0z', fill: INK }),
  );
}

type TileMark = 'plain' | 'remove' | 'add';

/** One small tile. `remove` = dashed heavy outline, `add` = inverted (reads in black & white too). */
function MiniTile(
  ctx: Ctx,
  key: string,
  ch: string,
  heightPt: number,
  mark: TileMark,
): ReactElement {
  if (ch === TILE_COMMA) {
    return h(
      Text,
      {
        key,
        style: {
          fontFamily: ctx.fonts.latin,
          fontWeight: 700,
          fontSize: heightPt * 0.8,
          width: heightPt * 0.3,
          textAlign: 'center',
          color: INK,
        },
      },
      ',',
    );
  }
  const width = heightPt * 0.7;
  const inverted = mark === 'add';
  return h(
    View,
    {
      key,
      style: {
        width,
        height: heightPt,
        marginHorizontal: heightPt * 0.05,
        borderWidth: mark === 'plain' ? 0.5 : 1.3,
        borderColor: mark === 'plain' ? '#888888' : INK,
        borderStyle: mark === 'remove' ? 'dashed' : 'solid',
        backgroundColor: inverted ? INK : mark === 'remove' ? '#e4e4e4' : '#ffffff',
        justifyContent: 'center',
        alignItems: 'center',
      },
    },
    ch === BLANK_TILE
      ? null
      : h(
          Text,
          {
            style: {
              fontFamily: ctx.fonts.latin,
              fontWeight: 700,
              fontSize: heightPt * 0.68,
              lineHeight: 1,
              color: inverted ? '#ffffff' : INK,
            },
          },
          ch,
        ),
  );
}

function TileRow(
  ctx: Ctx,
  key: string,
  tiles: string,
  heightPt: number,
  changed: ReadonlySet<number>,
  mark: TileMark,
): ReactElement {
  return h(
    View,
    { key, style: { flexDirection: 'row', alignItems: 'center' } },
    ...tiles
      .split('')
      .map((ch, i) => MiniTile(ctx, `t${i}`, ch, heightPt, changed.has(i + 1) ? mark : 'plain')),
  );
}

function CountList(ctx: Ctx, key: string, counts: TileCounts, heightPt: number): ReactElement {
  const entries = TILE_CHARS.filter((ch) => counts[ch] > 0);
  if (entries.length === 0) return txt(ctx, key, '—', heightPt * 0.7, { color: MUTED });
  return h(
    View,
    {
      key,
      style: {
        flexDirection: ctx.rtl ? 'row-reverse' : 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
      },
    },
    ...entries.map((ch: TileChar) =>
      h(
        View,
        {
          key: ch,
          style: { flexDirection: 'row', alignItems: 'center', marginRight: 8, marginBottom: 3 },
        },
        MiniTile(ctx, 't', ch, heightPt, 'plain'),
        h(
          Text,
          { style: { fontFamily: ctx.fonts.latin, fontSize: heightPt * 0.62, color: INK } },
          ` × ${counts[ch]}`,
        ),
      ),
    ),
  );
}

/**
 * Printable Swap Guide for the staff (A4): for every out-of-sync slot, the tiles on the board → the new
 * tiles, with the positions to change highlighted, then the tile totals against the spare kit.
 * Fits one page for typical guides (about 28 slots) and continues on further pages beyond that.
 */
export async function renderSwapGuidePdf(input: SwapGuidePdfInput): Promise<Buffer> {
  const locale: Locale = input.locale ?? 'fr';
  const ctx: Ctx = {
    fonts: fontSet(input.fontPair),
    theme: resolveTheme(input.colorTheme),
    locale,
    rtl: locale === 'ar',
  };
  const t = (key: Parameters<typeof translate>[1], params?: Parameters<typeof translate>[2]) =>
    translate(locale, key, params);
  const plan = swapGuidePlan(input);
  const rows = plan.slots.filter((r) => !r.ok || r.diff.changed);

  const marginPt = mm(12);
  const rowsAreaMm = 150;
  const rowMm = clamp(rows.length > 0 ? rowsAreaMm / rows.length : 12, 6.2, 12);
  const tilePt = mm(rowMm * 0.74);
  const bodyPt = clamp(mm(rowMm * 0.36), 7.5, 11);
  const dir = ctx.rtl ? 'row-reverse' : 'row';
  const date = toLocalDate(input.generatedAt ?? new Date());

  const header = h(
    View,
    {
      key: 'head',
      style: {
        borderBottomWidth: 1.5,
        borderBottomColor: ctx.theme.primary,
        paddingBottom: 6,
        marginBottom: 6,
      },
    },
    h(
      View,
      { style: { flexDirection: dir, justifyContent: 'space-between', alignItems: 'flex-end' } },
      txt(ctx, 'title', t('swapGuide.title'), 20, { fontWeight: 700, color: ctx.theme.primary }),
      txt(ctx, 'date', `${APP_NAME} · ${date}`, 8, { color: MUTED }),
    ),
    txt(
      ctx,
      'venue',
      input.menuLabel ? `${input.venueName} — ${input.menuLabel}` : input.venueName,
      11,
      { fontWeight: 700, marginTop: 2 },
    ),
    txt(ctx, 'intro', rows.length > 0 ? t('swapGuide.intro') : t('swapGuide.noChange'), 9, {
      color: MUTED,
      marginTop: 2,
    }),
  );

  const colIndex = 28;
  const colArrow = 22;
  const tilesCol = tilePt * 0.8 * (input.slotWidth + 3) + 16;

  const tableHead =
    rows.length > 0
      ? h(
          View,
          {
            key: 'th',
            style: {
              flexDirection: dir,
              alignItems: 'center',
              borderBottomWidth: 0.8,
              borderBottomColor: INK,
              paddingBottom: 3,
            },
          },
          h(View, { style: { width: colIndex } }, txt(ctx, 'a', '#', 8, { fontWeight: 700 })),
          h(
            View,
            { style: { flex: 1, paddingHorizontal: 3 } },
            txt(ctx, 'b', t('dashboard.menuEditor.itemName'), 8, { fontWeight: 700 }),
          ),
          h(
            View,
            { style: { width: tilesCol } },
            txt(ctx, 'c', t('swapGuide.oldTiles'), 8, { fontWeight: 700, textAlign: 'center' }),
          ),
          h(View, { style: { width: colArrow } }),
          h(
            View,
            { style: { width: tilesCol } },
            txt(ctx, 'd', t('swapGuide.newTiles'), 8, { fontWeight: 700, textAlign: 'center' }),
          ),
        )
      : null;

  const tableRows = rows.map((row, i) => {
    const source = row.slot.source;
    const name = source.variantLabel
      ? `${source.itemName} · ${source.variantLabel}`
      : source.itemName;
    const copies = Math.max(1, source.copies ?? 1);
    const changed = row.ok ? new Set(row.diff.swaps.map((s) => s.position)) : new Set<number>();
    const right: ReactElement[] = row.ok
      ? [
          h(
            View,
            { key: 'arrow', style: { width: colArrow, alignItems: 'center' } },
            Arrow('a', bodyPt * 1.5),
          ),
          h(
            View,
            { key: 'new', style: { width: tilesCol, alignItems: 'center' } },
            TileRow(ctx, 'n', row.diff.newTiles, tilePt, changed, 'add'),
          ),
        ]
      : [
          h(
            View,
            { key: 'err', style: { width: colArrow + tilesCol, paddingHorizontal: 4 } },
            txt(
              ctx,
              'e',
              row.code === 'SLOT_TOO_SMALL'
                ? t('swapGuide.slotTooSmall')
                : row.code === 'SHORT_FORMAT_PRECISION'
                  ? t('swapGuide.shortPrecision')
                  : row.message,
              bodyPt * 0.85,
              { fontWeight: 700 },
            ),
          ),
        ];
    return h(
      View,
      {
        key: `r${i}`,
        wrap: false,
        style: {
          flexDirection: dir,
          alignItems: 'center',
          minHeight: mm(rowMm),
          borderBottomWidth: 0.4,
          borderBottomColor: RULE,
        },
      },
      h(
        View,
        { style: { width: colIndex } },
        txt(ctx, 'idx', String(source.slotIndex), bodyPt, { fontWeight: 700 }),
      ),
      h(
        View,
        { style: { flex: 1, paddingHorizontal: 3 } },
        txt(ctx, 'name', name, bodyPt, { maxLines: 1, textOverflow: 'ellipsis' }),
        txt(
          ctx,
          'price',
          `${formatTND(row.slot.newMillimes, locale)}${copies > 1 ? `  ·  ×${copies}` : ''}`,
          bodyPt * 0.78,
          { color: MUTED },
        ),
      ),
      h(
        View,
        { style: { width: tilesCol, alignItems: 'center' } },
        TileRow(ctx, 'o', row.slot.currentTiles, tilePt, changed, 'remove'),
      ),
      ...right,
    );
  });

  const totalsTile = 13;
  const block = (key: string, title: string, body: ReactElement): ReactElement =>
    h(
      View,
      { key, style: { marginTop: 7 } },
      txt(ctx, 't', title, 9, { fontWeight: 700, marginBottom: 3 }),
      body,
    );
  const totals: ReactElement[] = [];
  if (rows.length > 0) {
    totals.push(
      block(
        'need',
        `${t('swapGuide.tilesNeeded')} (${totalTiles(plan.tilesNeeded)})`,
        CountList(ctx, 'l', plan.tilesNeeded, totalsTile),
      ),
      block(
        'left',
        t('swapGuide.sparesLeft'),
        CountList(ctx, 'l', plan.remainingSpares, totalsTile),
      ),
    );
    if (plan.needsRefill) {
      const missing = TILE_CHARS.filter((ch) => plan.shortfall[ch] > 0)
        .map((ch) =>
          t('swapGuide.notEnough', {
            count: plan.shortfall[ch],
            digit: ch === BLANK_TILE ? t('swapGuide.blank') : ch,
          }),
        )
        .join('  ·  ');
      totals.push(
        h(
          View,
          {
            key: 'refill',
            style: { marginTop: 8, padding: 6, borderWidth: 1.2, borderColor: INK },
          },
          txt(ctx, 'm', missing, 9, { fontWeight: 700 }),
          txt(ctx, 'o', t('swapGuide.orderRefill'), 8.5, { marginTop: 2 }),
        ),
      );
    }
    totals.push(
      h(
        View,
        {
          key: 'done',
          style: { flexDirection: dir, alignItems: 'center', marginTop: 12 },
        },
        h(View, { style: { width: 11, height: 11, borderWidth: 1, borderColor: INK } }),
        h(
          View,
          { style: { flex: 1, paddingHorizontal: 6 } },
          txt(ctx, 'c', t('swapGuide.markSynced'), 9.5),
        ),
      ),
    );
  }

  const legend =
    rows.length > 0
      ? h(
          View,
          {
            key: 'legend',
            style: { flexDirection: dir, alignItems: 'center', marginTop: 5, marginBottom: 2 },
          },
          MiniTile(ctx, 'r', '4', 10, 'remove'),
          h(View, { style: { marginHorizontal: 3 } }, Arrow('ar', 10)),
          MiniTile(ctx, 'a', '5', 10, 'add'),
          h(
            View,
            { style: { flex: 1, paddingHorizontal: 6 } },
            txt(ctx, 'lt', t('swapGuide.swapTile', { position: 1, remove: '4', add: '5' }), 7.5, {
              color: MUTED,
            }),
          ),
        )
      : null;

  const children = (
    [
      header,
      legend,
      tableHead,
      ...tableRows,
      h(View, { key: 'totals', wrap: false }, ...totals),
    ] as (ReactElement | null)[]
  ).filter((c): c is ReactElement => c !== null);

  return renderPdf(
    h(
      Document,
      {
        title: `${input.venueName} — ${t('swapGuide.title')}`,
        author: APP_NAME,
        creator: APP_NAME,
        subject: 'Swap Guide',
      },
      h(
        Page,
        {
          size: 'A4',
          style: { padding: marginPt, fontFamily: ctx.fonts.latin, backgroundColor: '#ffffff' },
        },
        ...children,
      ),
    ),
  );
}
