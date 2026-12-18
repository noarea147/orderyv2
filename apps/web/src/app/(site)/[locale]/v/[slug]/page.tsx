import { isLocale } from '@ordery/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { VenuePage, venueMetadata } from '@/components/web/venue/venue-page';

export const dynamic = 'force-dynamic';

type Props = {
  params: Promise<{ locale: string; slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** Same venue page in an explicit language (`/ar/v/<slug>`): the hreflang alternates of `/v/<slug>`. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, slug } = await params;
  if (!isLocale(locale)) notFound();
  return venueMetadata(decodeURIComponent(slug), locale);
}

export default async function Page({ params, searchParams }: Props) {
  const [{ locale, slug }, query] = await Promise.all([params, searchParams]);
  if (!isLocale(locale)) notFound();
  const tab = typeof query.tab === 'string' ? query.tab : undefined;
  return <VenuePage slug={decodeURIComponent(slug)} prefixed={locale} tab={tab} />;
}
