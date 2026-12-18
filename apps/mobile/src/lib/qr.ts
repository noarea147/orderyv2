import { parseOrderyLink } from '@ordery/shared';

import { endpoints } from '@/api/endpoints';

import { setTableContext } from './table';

export type ScanResult =
  | { kind: 'venue'; slug: string; table: { label: string; zone: string | null } | null }
  | { kind: 'invalid' }
  | { kind: 'not_found' };

/** Resolve a QR token (`GET /q/:token`, counts a qr_scan) and remember the table context. */
export async function resolveQrToken(token: string): Promise<ScanResult> {
  try {
    const ctx = await endpoints.qr(token);
    setTableContext(ctx, token);
    return { kind: 'venue', slug: ctx.venueSlug, table: ctx.table };
  } catch {
    return { kind: 'not_found' };
  }
}

/** Any scanned string → where to go. Accepts ordery:// links and https://…/q/<token> or /v/<slug>. */
export async function resolveScan(data: string): Promise<ScanResult> {
  const link = parseOrderyLink(data.trim());
  if (!link) return { kind: 'invalid' };
  if (link.kind === 'venue') return { kind: 'venue', slug: link.slug, table: null };
  return resolveQrToken(link.qrToken);
}
