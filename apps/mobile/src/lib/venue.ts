import type { VenueDetail } from '@ordery/shared';
import { useQuery } from '@tanstack/react-query';

import { endpoints } from '@/api/endpoints';

import { useLocation } from './location';
import type { TableContext } from './table';

export function useVenue(slug: string | undefined) {
  const { coords } = useLocation();
  return useQuery({
    queryKey: ['venue', slug, coords ? `${coords.lat},${coords.lng}` : null],
    queryFn: () => endpoints.venue(slug as string, coords),
    enabled: !!slug,
  });
}

export function useVenueMenu(slug: string | undefined) {
  return useQuery({
    queryKey: ['menu', slug],
    queryFn: () => endpoints.venueMenu(slug as string),
    enabled: !!slug,
  });
}

export type OrderMode = 'dine_in' | 'pickup';

/**
 * Which ordering modes are open to this customer: dine-in needs a fresh table QR of this venue,
 * pickup needs the venue's pickup toggle. Empty = browse only.
 */
export function orderingModes(
  venue: Pick<VenueDetail, 'id' | 'ordering'> | null | undefined,
  table: Pick<TableContext, 'venueId' | 'table' | 'dineInEnabled'> | null,
): OrderMode[] {
  if (!venue?.ordering.enabled) return [];
  const modes: OrderMode[] = [];
  if (venue.ordering.dineIn && table?.table && table.venueId === venue.id && table.dineInEnabled) modes.push('dine_in');
  if (venue.ordering.pickup) modes.push('pickup');
  return modes;
}
