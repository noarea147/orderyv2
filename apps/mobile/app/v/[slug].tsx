import { type Href, Redirect, useLocalSearchParams } from 'expo-router';

/** Universal link `https://<domain>/v/<slug>` → venue screen. */
export default function VenueLink() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  return <Redirect href={`/venue/${slug}` as Href} />;
}
