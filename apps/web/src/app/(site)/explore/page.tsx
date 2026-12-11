import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { ExploreClient } from '@/components/web/explore/explore-client';
import { normalizeExploreParams } from '@/components/web/explore/params';
import { serverNow } from '@/server/clock';
import { parseExploreQuery, runSearch } from '@/server/web/explore';
import { pageLocale } from '@/server/web/site';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 30;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({ searchParams }: { searchParams: SearchParams }): Promise<Metadata> {
  const t = await getTranslations('web.explore');
  const params = normalizeExploreParams(await searchParams);
  const filtered = Object.keys(params).length > 0;
  return {
    title: params.q ? t('resultsFor', { q: params.q }) : t('metaTitle'),
    description: t('metaDescription'),
    alternates: { canonical: '/explore' },
    // Filtered variants are infinite: only the plain page is indexed (listing pages cover areas).
    robots: filtered ? { index: false, follow: true } : undefined,
  };
}

export default async function ExplorePage({ searchParams }: { searchParams: SearchParams }) {
  const params = normalizeExploreParams(await searchParams);
  const [locale, now] = await Promise.all([pageLocale(), serverNow()]);
  const result = await runSearch(parseExploreQuery(params, PAGE_SIZE), { locale, now, withBanner: true });
  return (
    <ExploreClient
      params={params}
      result={{ items: result.items, nextCursor: result.nextCursor, total: result.total, banner: result.banner }}
      pageSize={PAGE_SIZE}
    />
  );
}
