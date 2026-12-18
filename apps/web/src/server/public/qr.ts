/**
 * QR tokens: a table token (`Table.qrToken`) gives the venue + table context; a venue token
 * (`Venue.qrToken`, the general QR with no table) gives the venue only.
 */
import { prisma } from '@ordery/db';
import type { QrContext } from '@ordery/shared';
import { ApiError } from '../errors';
import { orderingAvailability } from './venue';

export async function resolveQrToken(token: string): Promise<QrContext> {
  const table = await prisma.table.findUnique({
    where: { qrToken: token },
    select: {
      id: true,
      label: true,
      zone: true,
      venue: { select: { id: true, slug: true, name: true, status: true } },
    },
  });
  const venue =
    table?.venue ??
    (await prisma.venue.findUnique({
      where: { qrToken: token },
      select: { id: true, slug: true, name: true, status: true },
    }));
  if (!venue || venue.status !== 'published') throw new ApiError('NOT_FOUND', 'Unknown QR code');
  const ordering = await orderingAvailability(venue.id);
  return {
    venueId: venue.id,
    venueSlug: venue.slug,
    venueName: venue.name,
    table: table ? { id: table.id, label: table.label, zone: table.zone } : null,
    orderingEnabled: ordering.enabled,
    dineInEnabled: ordering.dineIn,
    pickupEnabled: ordering.pickup,
    showBranding: ordering.showBranding,
  };
}
