export interface StoreLinks {
  ios: string | null;
  android: string | null;
}

/**
 * App store page for a visitor's platform: iPhone / iPad → App Store only, Android → Google Play
 * only (the other store is useless there), anything else → whichever exists. `null` = no link to show.
 */
export function storeLinkFor(userAgent: string | null | undefined, links: StoreLinks): string | null {
  const ua = userAgent ?? '';
  const ios = links.ios || null;
  const android = links.android || null;
  if (/iPhone|iPad|iPod/i.test(ua)) return ios;
  if (/Android/i.test(ua)) return android;
  // iPadOS Safari presents itself as a Mac.
  if (/Macintosh/i.test(ua)) return ios ?? android;
  return android ?? ios;
}
