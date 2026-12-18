'use client';

import type { BannerDto } from '@ordery/shared';
import { Badge } from '@ordery/ui';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { trackWeb } from '@/lib/web-analytics';

/** Sponsored banner campaign, always labelled. Impressions are counted server-side, clicks here. */
export function SponsoredBanner({ banner }: { banner: BannerDto }) {
  const t = useTranslations('common');
  const onClick = () => {
    if (banner.venueId) trackWeb({ venueId: banner.venueId, type: 'boost_click', meta: { bannerId: banner.id } });
  };
  const className = 'relative block overflow-hidden rounded-2xl border bg-muted shadow-soft';
  const content = (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element -- already resized to WebP on upload */}
      <img src={banner.image.full} alt="" loading="lazy" className="aspect-[3/1] w-full object-cover" />
      <Badge variant="sponsored" className="absolute start-2 top-2 shadow-soft">
        {t('sponsored')}
      </Badge>
    </>
  );
  if (banner.targetVenueSlug) {
    return (
      <Link href={`/v/${banner.targetVenueSlug}`} onClick={onClick} className={className} data-testid="sponsored-banner">
        {content}
      </Link>
    );
  }
  if (banner.targetUrl) {
    return (
      <a
        href={banner.targetUrl}
        target="_blank"
        rel="noopener noreferrer sponsored"
        onClick={onClick}
        className={className}
        data-testid="sponsored-banner"
      >
        {content}
      </a>
    );
  }
  return (
    <div className={className} data-testid="sponsored-banner">
      {content}
    </div>
  );
}
