import { prisma } from '@ordery/db';
import { LOCALES } from '@ordery/shared';
import type { MetadataRoute } from 'next';
import { listingCombos, listingPath } from '@/server/web/listing';
import { absoluteUrl } from '@/server/web/site';

export const dynamic = 'force-dynamic';

/**
 * sitemap.xml: static public pages, every published venue (with its language alternates) and every
 * listing page (type × governorate [× neighborhood]) that holds at least one published venue, in
 * the three languages.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [venues, combos] = await Promise.all([
    prisma.venue.findMany({
      where: { status: 'published' },
      select: { slug: true, updatedAt: true, menuUpdatedAt: true },
      orderBy: { slug: 'asc' },
    }),
    listingCombos(),
  ]);

  const staticPages: MetadataRoute.Sitemap = [
    { url: absoluteUrl('/'), changeFrequency: 'daily', priority: 1 },
    { url: absoluteUrl('/explore'), changeFrequency: 'daily', priority: 0.8 },
    { url: absoluteUrl('/business/pricing'), changeFrequency: 'monthly', priority: 0.6 },
    { url: absoluteUrl('/legal/terms'), changeFrequency: 'yearly', priority: 0.2 },
    { url: absoluteUrl('/legal/privacy'), changeFrequency: 'yearly', priority: 0.2 },
    { url: absoluteUrl('/legal/sponsored'), changeFrequency: 'yearly', priority: 0.2 },
    { url: absoluteUrl('/account/delete'), changeFrequency: 'yearly', priority: 0.2 },
  ];

  const venuePages: MetadataRoute.Sitemap = venues.map((v) => {
    const updated = v.menuUpdatedAt && v.menuUpdatedAt > v.updatedAt ? v.menuUpdatedAt : v.updatedAt;
    return {
      url: absoluteUrl(`/v/${v.slug}`),
      lastModified: updated,
      changeFrequency: 'weekly',
      priority: 0.9,
      alternates: {
        languages: Object.fromEntries(LOCALES.map((l) => [l, absoluteUrl(`/${l}/v/${v.slug}`)])),
      },
    };
  });

  const listingPages: MetadataRoute.Sitemap = combos.flatMap((c) => {
    const paths = Object.fromEntries(
      LOCALES.map((l) => [
        l,
        absoluteUrl(listingPath({ locale: l, type: c.type, governorate: c.governorate, neighborhoodSlug: c.neighborhood?.slug })),
      ]),
    );
    return LOCALES.map((l) => ({
      url: paths[l]!,
      lastModified: c.lastModified ?? undefined,
      changeFrequency: 'weekly' as const,
      priority: c.neighborhood ? 0.7 : 0.6,
      alternates: { languages: paths },
    }));
  });

  return [...staticPages, ...venuePages, ...listingPages];
}
