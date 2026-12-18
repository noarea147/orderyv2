import { prisma, readImage } from '@ordery/db';
import { describeOpenStatus, formatTimeHM, isLocale, toLocale, type Locale } from '@ordery/shared';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { QR_SCAN_HEADER } from '@/i18n/config';
import { storeLinkFor } from '@/lib/store-link';
import { trackEvent } from '@/server/analytics';
import { getSession } from '@/server/auth/session';
import { serverNow } from '@/server/clock';
import { isApiError } from '@/server/errors';
import { getQrMenu } from '@/server/orders/cache';
import { loadHours, openStatusOf } from '@/server/public/hours';
import { resolveQrToken } from '@/server/public/qr';
import { QrMenu, type QrMenuVenue } from '../_components/qr-menu';

export const dynamic = 'force-dynamic';

interface Props {
  params: Promise<{ token: string }>;
}

async function loadContext(token: string) {
  try {
    return await resolveQrToken(token);
  } catch (error) {
    if (isApiError(error) && error.code === 'NOT_FOUND') return null;
    throw error;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token } = await params;
  const ctx = await loadContext(token);
  const t = await getTranslations('menu');
  // QR pages are personal (table context): never indexed.
  return { title: ctx ? `${t('title')} · ${ctx.venueName}` : t('title'), robots: { index: false, follow: false } };
}

export default async function QrMenuPage({ params }: Props) {
  const { token } = await params;
  const ctx = await loadContext(token);
  if (!ctx) notFound();

  const [now, auth, localeRaw] = await Promise.all([serverNow(), getSession(), getLocale()]);
  const locale: Locale = toLocale(localeRaw);
  const [venue, menu, hours] = await Promise.all([
    prisma.venue.findUniqueOrThrow({
      where: { id: ctx.venueId },
      select: {
        id: true,
        slug: true,
        name: true,
        logo: true,
        coverImage: true,
        themeColor: true,
        languages: true,
        taxServiceNote: true,
        minOrderMillimes: true,
        pickupPrepMinutes: true,
        qrToken: true,
        menuUpdatedAt: true,
      },
    }),
    getQrMenu(ctx.venueId, { locale, now }),
    loadHours([ctx.venueId], now),
  ]);
  const status = openStatusOf(ctx.venueId, hours);
  const label = describeOpenStatus(status, now);

  const requestHeaders = await headers();
  // Every refresh, language switch and "back to menu" renders this page again: the middleware says
  // which render is the actual scan.
  if (requestHeaders.get(QR_SCAN_HEADER) === '1') {
    trackEvent({
      venueId: ctx.venueId,
      type: 'qr_scan',
      source: 'qr',
      tableId: ctx.table?.id ?? null,
      meta: { via: 'web_menu' },
      at: now,
    });
  }

  const data: QrMenuVenue = {
    id: venue.id,
    slug: venue.slug,
    name: venue.name,
    logo: readImage(venue.logo),
    cover: readImage(venue.coverImage),
    themeColor: venue.themeColor,
    languages: venue.languages.filter(isLocale),
    taxServiceNote: venue.taxServiceNote,
    minOrderMillimes: venue.minOrderMillimes,
    pickupPrepMinutes: venue.pickupPrepMinutes,
    menuUpdatedAt: venue.menuUpdatedAt ? venue.menuUpdatedAt.toISOString() : null,
    open: {
      isOpen: status.isOpen || status.reason === 'no_hours',
      labelKey: label.key,
      labelParams: {
        ...(label.params.time ? { time: label.params.time } : {}),
        ...(typeof label.params.weekday === 'number'
          ? { day: new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2023, 0, 1 + label.params.weekday))) }
          : {}),
      },
      closesAt: status.closesAt ? status.closesAt.toISOString() : null,
      closesAtLabel: status.closesAt ? formatTimeHM(status.closesAt) : null,
    },
  };

  const appUrl = storeLinkFor(requestHeaders.get('user-agent'), {
    ios: process.env.NEXT_PUBLIC_IOS_APP_URL || null,
    android: process.env.NEXT_PUBLIC_ANDROID_APP_URL || null,
  });

  return (
    <QrMenu
      qrToken={token}
      venue={data}
      context={ctx}
      menus={menu.menus}
      serverNow={now.toISOString()}
      user={auth.user ? { name: auth.user.name, phone: auth.user.phone ?? null } : null}
      appUrl={appUrl}
    />
  );
}

