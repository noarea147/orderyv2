import type { QrContext } from '@ordery/shared';

import { STORAGE_KEYS } from './storage';
import { createStore, useStore } from './store';

/** Where the customer is sitting, from a scanned QR (expires after 4 h). */
export interface TableContext extends QrContext {
  qrToken: string;
  scannedAt: string;
}

const TTL_MS = 4 * 60 * 60 * 1000;

export const tableStore = createStore<TableContext | null>(null, STORAGE_KEYS.table);

export function setTableContext(ctx: QrContext, qrToken: string): void {
  tableStore.set({ ...ctx, qrToken, scannedAt: new Date().toISOString() });
}

export function clearTableContext(): void {
  tableStore.set(null);
}

export function isFresh(ctx: TableContext | null, now = Date.now()): ctx is TableContext {
  return !!ctx && now - new Date(ctx.scannedAt).getTime() < TTL_MS;
}

/** The QR context for this venue, if fresh. */
export function useTableContext(venueId?: string | null): TableContext | null {
  const ctx = useStore(tableStore);
  if (!isFresh(ctx)) return null;
  if (venueId && ctx.venueId !== venueId) return null;
  return ctx;
}
