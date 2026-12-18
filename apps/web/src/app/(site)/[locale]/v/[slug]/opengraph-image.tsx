import { APP_NAME } from '@ordery/shared';
import OpenGraphImage from '../../../v/[slug]/opengraph-image';

/** Same Open Graph card as `/v/<slug>` for the locale-prefixed venue page. */
export const runtime = 'nodejs';
export const alt = APP_NAME;
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default async function LocaleOpenGraphImage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { slug } = await params;
  return OpenGraphImage({ params: Promise.resolve({ slug }) });
}
