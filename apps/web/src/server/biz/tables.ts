/** Tables and QR codes (spec §6.5). */
import { prisma, readImage, type Table } from '@tawla/db';
import { renderTableQrSheetPdf, qrSvg, type PdfImage } from '@tawla/pdf';
import { hasFeature, qrUrl, toLocale, type Locale } from '@tawla/shared';
import { env } from '../env';
import { log } from '../logger';
import { getVenuePlan } from '../plan';
import { getStorage, keyFromUrl } from '../storage';

export const MAX_TABLES_PER_VENUE = 300;

export function toTableDto(table: Table) {
  return {
    id: table.id,
    venueId: table.venueId,
    label: table.label,
    zone: table.zone,
    qrToken: table.qrToken,
    qrUrl: qrUrl(env.appUrl, table.qrToken),
    order: table.order,
    createdAt: table.createdAt,
  };
}

/** Natural sort of labels: T2 before T10. */
export function compareLabels(a: string, b: string): number {
  return a.localeCompare(b, 'fr', { numeric: true, sensitivity: 'base' });
}

/** `prefix` + numbers `from…to` → labels (`T1`…`T30`). */
export function bulkLabels(prefix: string, from: number, to: number): string[] {
  const out: string[] = [];
  for (let n = from; n <= to; n += 1) out.push(`${prefix}${n}`);
  return out;
}

/** QR code SVG of a URL (print quality, error correction Q). */
export function qrSvgResponse(url: string, filename: string, download: boolean): Response {
  return new Response(qrSvg(url, { margin: 4 }), {
    headers: {
      'content-type': 'image/svg+xml; charset=utf-8',
      'cache-control': 'private, max-age=60',
      'content-disposition': `${download ? 'attachment' : 'inline'}; filename="${filename}"`,
    },
  });
}

export function safeFilename(name: string): string {
  return (
    name
      .normalize('NFD')
      .replace(/[^\w.-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '') || 'qr'
  );
}

/** Loads a stored image as PNG for the PDF renderer (WebP is not supported there). */
async function logoForPdf(json: unknown): Promise<PdfImage | null> {
  const image = readImage(json);
  if (!image) return null;
  try {
    let bytes: Buffer | null = null;
    const key = keyFromUrl(image.card);
    if (key) {
      bytes = (await getStorage().get(key))?.body ?? null;
    } else if (/^https?:\/\//.test(image.card)) {
      const response = await fetch(image.card, { signal: AbortSignal.timeout(4000) });
      if (response.ok) bytes = Buffer.from(await response.arrayBuffer());
    }
    if (!bytes) return null;
    const { default: sharp } = await import('sharp');
    return {
      data: await sharp(bytes).resize(400, 400, { fit: 'inside' }).png().toBuffer(),
      format: 'png',
    };
  } catch (err) {
    log().warn({ err }, 'logo could not be loaded for the QR sheet');
    return null;
  }
}

/** A4 sheet of QR cards (venue branding, table label + zone), optionally with the general venue QR first. */
export async function renderQrSheet(
  venueId: string,
  options: {
    tableIds?: string[];
    includeVenueQr: boolean;
    locale: Locale | string | null | undefined;
  },
): Promise<Buffer> {
  const venue = await prisma.venue.findUniqueOrThrow({
    where: { id: venueId },
    select: { id: true, name: true, logo: true, qrToken: true, themeColor: true },
  });
  const tables = await prisma.table.findMany({
    where: { venueId, ...(options.tableIds?.length ? { id: { in: options.tableIds } } : {}) },
  });
  tables.sort((a, b) => a.order - b.order || compareLabels(a.label, b.label));
  const plan = await getVenuePlan(venueId);
  return renderTableQrSheetPdf({
    venue: { name: venue.name, logo: await logoForPdf(venue.logo) },
    tables: tables.map((t) => ({
      label: t.label,
      zone: t.zone,
      url: qrUrl(env.appUrl, t.qrToken),
    })),
    venueQr: options.includeVenueQr ? { url: qrUrl(env.appUrl, venue.qrToken) } : null,
    locale: toLocale(options.locale),
    showBranding: !hasFeature(plan.limits, 'noBranding'),
    colorTheme: venue.themeColor,
  });
}
