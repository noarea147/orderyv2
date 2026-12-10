import type { Metadata } from 'next';
import { ListingPage, listingMetadata } from '@/components/web/listing-page';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ locale: string; type: string; governorate: string; neighborhood: string }> };

/** `/fr/cafe/tunis/la-marsa` — cafés of a neighborhood. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return listingMetadata(await params);
}

export default async function Page({ params }: Props) {
  return <ListingPage segments={await params} />;
}
