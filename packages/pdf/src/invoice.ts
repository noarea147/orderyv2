import type { ReactElement } from 'react';
import { Document, Page } from '@react-pdf/renderer';
import { APP_NAME, formatTND, toLocalDate, translate, type Locale } from '@ordery/shared';
import { fontSet, hasArabic, type FontSet } from './fonts';
import { Text, View, h, renderPdf, type Sty } from './primitives';
import { DEFAULT_THEME_COLOR } from './theme';
import { mm } from './units';

export interface InvoiceParty {
  name: string;
  /** Address, phone, email… one per line. */
  lines?: string[];
  taxId?: string | null;
}

export interface InvoicePdfInput {
  locale?: Locale;
  /** e.g. `TWL-202612-AB12CD`. */
  number: string;
  issuer: InvoiceParty;
  customer: InvoiceParty;
  paidAt: Date;
  paymentMethod: 'cash' | 'konnect';
  items: { description: string; detail?: string | null; amountMillimes: number }[];
  /** Part of the total given back. */
  refundedMillimes?: number;
}

const INK = '#111111';
const MUTED = '#666666';
const RULE = '#cccccc';

/** `2026-12-11` (Africa/Tunis) → `11/12/2026`. */
function dayLabel(date: Date): string {
  return toLocalDate(date).split('-').reverse().join('/');
}

/** One-page A4 invoice of a paid platform purchase (plan, boost, banner, physical menu). */
export async function renderInvoicePdf(input: InvoicePdfInput): Promise<Buffer> {
  const locale: Locale = input.locale ?? 'fr';
  const rtl = locale === 'ar';
  const fonts: FontSet = fontSet();
  const t = (key: string) =>
    translate(locale, `growth.billing.invoicePdf.${key}` as Parameters<typeof translate>[1]);
  const row = rtl ? ('row-reverse' as const) : ('row' as const);
  const start = rtl ? ('right' as const) : ('left' as const);
  const end = rtl ? ('left' as const) : ('right' as const);

  const txt = (key: string, text: string, size: number, extra: Sty = {}): ReactElement =>
    h(
      Text,
      {
        key,
        style: {
          fontFamily: fonts.for(text),
          fontSize: size,
          color: INK,
          textAlign: start,
          ...(hasArabic(text) ? { direction: 'rtl' as const } : {}),
          ...extra,
        },
      },
      text,
    );

  const party = (key: string, title: string, p: InvoiceParty): ReactElement =>
    h(
      View,
      { key, style: { width: '48%' } },
      txt('title', title, 8, { color: MUTED, marginBottom: 3 }),
      txt('name', p.name, 11, { fontWeight: 700 }),
      ...(p.lines ?? []).filter(Boolean).map((line, i) => txt(`l${i}`, line, 9, { marginTop: 2 })),
      // Label and number apart: a Latin number inside an Arabic sentence can be reordered.
      p.taxId
        ? h(
            View,
            { key: 'tax', style: { flexDirection: row, marginTop: 2 } },
            txt('k', t('taxId'), 9, { color: MUTED }),
            txt('v', p.taxId, 9, { marginHorizontal: 5 }),
          )
        : null,
    );

  const fact = (key: string, label: string, value: string): ReactElement =>
    h(
      View,
      { key, style: { width: '33%' } },
      txt('k', label, 8, { color: MUTED, marginBottom: 2 }),
      txt('v', value, 10, { fontWeight: 700 }),
    );

  const amountRow = (key: string, label: string, millimes: number, strong = false): ReactElement =>
    h(
      View,
      { key, style: { flexDirection: row, justifyContent: 'space-between', paddingVertical: 4 } },
      txt('k', label, strong ? 12 : 10, strong ? { fontWeight: 700 } : {}),
      txt('v', formatTND(millimes, locale), strong ? 12 : 10, {
        textAlign: end,
        ...(strong ? { fontWeight: 700 } : {}),
      }),
    );

  const total = input.items.reduce((sum, item) => sum + item.amountMillimes, 0);
  const refunded = input.refundedMillimes ?? 0;

  return renderPdf(
    h(
      Document,
      { title: `${t('title')} ${input.number}`, author: input.issuer.name, creator: APP_NAME },
      h(
        Page,
        { size: 'A4', style: { padding: mm(18), backgroundColor: '#ffffff' } },
        h(
          View,
          {
            key: 'head',
            style: {
              flexDirection: row,
              justifyContent: 'space-between',
              alignItems: 'flex-end',
              borderBottomWidth: 1.5,
              borderBottomColor: DEFAULT_THEME_COLOR,
              paddingBottom: 8,
              marginBottom: 18,
            },
          },
          txt('title', t('title'), 24, { fontWeight: 700, color: DEFAULT_THEME_COLOR }),
          txt('app', APP_NAME, 14, { fontWeight: 700 }),
        ),
        h(
          View,
          { key: 'facts', style: { flexDirection: row, marginBottom: 20 } },
          fact('number', t('number'), input.number),
          fact('date', t('paidOn'), dayLabel(input.paidAt)),
          fact('method', t('method'), t(`methods.${input.paymentMethod}`)),
        ),
        h(
          View,
          {
            key: 'parties',
            style: { flexDirection: row, justifyContent: 'space-between', marginBottom: 24 },
          },
          party('from', t('from'), input.issuer),
          party('to', t('billedTo'), input.customer),
        ),
        h(
          View,
          {
            key: 'th',
            style: {
              flexDirection: row,
              justifyContent: 'space-between',
              borderBottomWidth: 1,
              borderBottomColor: INK,
              paddingBottom: 4,
            },
          },
          txt('a', t('description'), 9, { fontWeight: 700 }),
          txt('b', t('amount'), 9, { fontWeight: 700, textAlign: end }),
        ),
        ...input.items.map((item, i) =>
          h(
            View,
            {
              key: `i${i}`,
              style: {
                flexDirection: row,
                justifyContent: 'space-between',
                borderBottomWidth: 0.5,
                borderBottomColor: RULE,
                paddingVertical: 7,
              },
            },
            h(
              View,
              { key: 'd', style: { flex: 1 } },
              txt('n', item.description, 10),
              item.detail ? txt('s', item.detail, 8.5, { color: MUTED, marginTop: 2 }) : null,
            ),
            txt('p', formatTND(item.amountMillimes, locale), 10, { width: 110, textAlign: end }),
          ),
        ),
        h(
          View,
          {
            key: 'totals',
            style: { width: '50%', marginTop: 12, alignSelf: rtl ? 'flex-start' : 'flex-end' },
          },
          amountRow('total', t('total'), total, true),
          refunded > 0 ? amountRow('refunded', t('refunded'), refunded) : null,
          refunded > 0 ? amountRow('net', t('net'), total - refunded, true) : null,
        ),
        txt('footer', t('footer'), 8, { color: MUTED, marginTop: 30 }),
      ),
    ),
  );
}
