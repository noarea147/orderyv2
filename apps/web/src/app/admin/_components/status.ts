import type { VenueStatus } from '@tawla/shared';

/** Badge variant of a venue status (server and client). */
export function statusVariant(status: VenueStatus): 'success' | 'warning' | 'destructive' {
  return status === 'published' ? 'success' : status === 'draft' ? 'warning' : 'destructive';
}
