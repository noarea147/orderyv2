import Image from 'next/image';
import type { Locale } from '@ordery/shared';
import { GOOGLE_PLAY_APP_URL } from '@/lib/store-link';

const BADGE_ASSETS: Record<Locale, string> = {
  en: '/images/store/google-play-en.png',
  fr: '/images/store/google-play-fr.png',
  ar: '/images/store/google-play-ar.png',
};

const BADGE_LABELS: Record<Locale, string> = {
  en: 'Get it on Google Play',
  fr: 'Disponible sur Google Play',
  ar: 'احصل عليه من Google Play',
};

/** Unmodified, localized Google Play badge artwork linking to Ordery's Play listing. */
export function GooglePlayBadge({
  compact = false,
  locale,
  className = 'h-10 w-auto',
  linkClassName = '',
  href = GOOGLE_PLAY_APP_URL,
}: {
  compact?: boolean;
  locale: Locale;
  className?: string;
  linkClassName?: string;
  href?: string;
}) {
  const label = BADGE_LABELS[locale];
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      className={`inline-flex shrink-0 items-center rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${linkClassName}`}
    >
      {compact ? <span className="whitespace-nowrap text-sm font-semibold text-primary underline-offset-4 hover:underline">Google Play ↗</span> : <Image src={BADGE_ASSETS[locale]} alt={label} width={646} height={250} className={className} />}
    </a>
  );
}
