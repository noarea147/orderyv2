import type { Metadata } from 'next';
import { VenuePage, venueMetadata } from '@/components/web/venue/venue-page';

export const dynamic = 'force-dynamic';

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  return venueMetadata(decodeURIComponent(slug), null);
}

export default async function Page({ params, searchParams }: Props) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const tab = typeof query.tab === 'string' ? query.tab : undefined;
  return <VenuePage slug={decodeURIComponent(slug)} prefixed={null} tab={tab} />;
}
