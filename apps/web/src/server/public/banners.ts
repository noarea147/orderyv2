/** Live sponsored banners for public feeds: `home_top` (home feed) and `search_inline` (search results). */
import { type BannerPlacement, prisma, readImage } from '@ordery/db';
import { scopeCoversLocation, type BannerDto } from '@ordery/shared';
import type { Area } from './context';

/**
 * The banner to show for a placement in an area (any live one when the area is unknown), or null.
 * The least shown one first, so concurrent campaigns share the placement.
 */
export async function liveBanner(placement: BannerPlacement, area: Area, now: Date): Promise<BannerDto | null> {
  const rows = await prisma.banner.findMany({
    where: {
      placement,
      // `approved` = approved by the admin but not paid yet (growth area): never shown.
      status: 'active',
      startsAt: { lte: now },
      endsAt: { gt: now },
    },
    orderBy: [{ impressions: 'asc' }, { id: 'asc' }],
    include: {
      targetVenue: { select: { slug: true, status: true } },
      venue: { select: { slug: true, status: true } },
    },
    take: 50,
  });
  const banner = rows.find((b) => {
    const scope = { kind: b.scopeKind, governorate: b.governorate, neighborhood: b.neighborhood };
    if (b.venue && b.venue.status !== 'published') return false;
    return area.governorate ? scopeCoversLocation(scope, area) : true;
  });
  const image = banner ? readImage(banner.image) : null;
  if (!banner || !image) return null;
  const target = banner.targetVenue?.status === 'published' ? banner.targetVenue.slug : null;
  // Clients open the venue when there is one: a campaign towards a URL must not carry its own venue.
  const fallback = !banner.targetUrl && banner.venue?.status === 'published' ? banner.venue.slug : null;
  return {
    id: banner.id,
    venueId: banner.venueId,
    image,
    targetUrl: banner.targetUrl,
    targetVenueSlug: target ?? fallback,
    placement: banner.placement,
    scope: {
      kind: banner.scopeKind,
      governorate: banner.governorate,
      neighborhood: banner.neighborhood,
    },
    startsAt: banner.startsAt.toISOString(),
    endsAt: banner.endsAt.toISOString(),
    status: banner.status,
    impressions: banner.impressions,
    clicks: banner.clicks,
    sponsored: true,
  };
}
