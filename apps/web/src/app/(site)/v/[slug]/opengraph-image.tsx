/**
 * Open Graph card of a venue (1200×630): cover photo, name, area, rating and type. Unknown or
 * unpublished venues get the plain brand card. Fonts: Cairo (covers Latin + Arabic names).
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { prisma, readImage } from '@ordery/db';
import { APP_NAME, VENUE_TYPE_LABELS, isLocale, labelOf, type VenueType } from '@ordery/shared';
import { ImageResponse } from 'next/og';
import { cookies } from 'next/headers';
import { sniffImage } from '@/server/images';
import { readImageBytes } from '@/server/storage';

export const runtime = 'nodejs';
export const alt = APP_NAME;
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

async function font(file: string): Promise<ArrayBuffer | null> {
  for (const base of [process.cwd(), join(process.cwd(), '..', '..')]) {
    try {
      const buf = await readFile(join(base, 'packages', 'pdf', 'fonts', file));
      return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
    } catch {
      // try the next base
    }
  }
  return null;
}

/** Cover as a data URL (the OG renderer must not hang on a slow image host). */
async function coverDataUrl(src: string | null): Promise<string | null> {
  if (!src) return null;
  try {
    // Our own storage or the seed's placeholder host only: the URL comes from the venue's owner.
    const bytes = await readImageBytes(src, { timeoutMs: 3000 });
    const kind = bytes ? sniffImage(bytes) : null;
    if (!bytes || (kind !== 'jpeg' && kind !== 'png')) return null; // satori cannot decode WebP
    const type = kind === 'png' ? 'image/png' : 'image/jpeg';
    return `data:${type};base64,${bytes.toString('base64')}`;
  } catch {
    return null;
  }
}

export default async function OpenGraphImage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const cookieLocale = (await cookies()).get('ordery_locale')?.value;
  const locale = isLocale(cookieLocale) ? cookieLocale : 'fr';
  const venue = await prisma.venue.findFirst({
    where: { slug: decodeURIComponent(slug), status: 'published' },
    select: { name: true, neighborhood: true, city: true, types: true, avgRating: true, reviewCount: true, coverImage: true },
  });
  const [regular, bold] = await Promise.all([font('Cairo-Regular.ttf'), font('Cairo-Bold.ttf')]);
  const mark = await readFile(join(process.cwd(), 'public', 'ordery.png'));
  const fonts = [
    ...(regular ? [{ name: 'Cairo', data: regular, weight: 400 as const, style: 'normal' as const }] : []),
    ...(bold ? [{ name: 'Cairo', data: bold, weight: 700 as const, style: 'normal' as const }] : []),
  ];
  const cover = venue ? await coverDataUrl(readImage(venue.coverImage)?.card ?? null) : null;
  const type = venue?.types[0] ? labelOf(VENUE_TYPE_LABELS[venue.types[0] as VenueType], locale) : '';

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          position: 'relative',
          fontFamily: 'Cairo',
          background: 'linear-gradient(135deg, #321e15 0%, #bf4809 100%)',
          color: '#fff',
        }}
      >
        {cover ? (
          // eslint-disable-next-line @next/next/no-img-element -- rendered by satori, not the browser
          <img src={cover} alt="" width={1200} height={630} style={{ position: 'absolute', inset: 0, objectFit: 'cover', width: 1200, height: 630 }} />
        ) : null}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            background: 'linear-gradient(180deg, rgba(0,0,0,0.05) 30%, rgba(0,0,0,0.78) 100%)',
          }}
        />
        <div style={{ position: 'absolute', top: 44, left: 56, display: 'flex', alignItems: 'center', gap: 14 }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- rendered by Satori */}
          <img src={`data:image/png;base64,${mark.toString('base64')}`} width={58} height={58} alt="" />
          <span style={{ fontSize: 36, fontWeight: 700 }}>{APP_NAME}</span>
        </div>
        <div style={{ position: 'absolute', left: 56, right: 56, bottom: 52, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {type ? (
            <span style={{ fontSize: 28, opacity: 0.9 }}>
              {type}
              {venue ? ` · ${venue.neighborhood}, ${venue.city}` : ''}
            </span>
          ) : null}
          <span style={{ fontSize: venue && venue.name.length > 28 ? 64 : 80, fontWeight: 700, lineHeight: 1.1 }}>
            {venue?.name ?? APP_NAME}
          </span>
          {venue && venue.reviewCount > 0 ? (
            <span style={{ fontSize: 32, display: 'flex', gap: 12, alignItems: 'center' }}>
              <svg width="34" height="34" viewBox="0 0 24 24"><path fill="#f5b301" d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" /></svg>
              {`${venue.avgRating.toFixed(1)} · ${venue.reviewCount}`}
            </span>
          ) : null}
        </div>
      </div>
    ),
    { ...size, fonts: fonts.length ? fonts : undefined },
  );
}
