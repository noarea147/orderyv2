import { prisma } from '@ordery/db';
import type { MenuDto, MenuItemDto } from '@ordery/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { availableDietFilters, matchesDiet } from '@/app/(qr)/q/_components/diet-filters';
import { contrastOn } from '@/app/(qr)/q/_components/store';
import { cartLineLabels } from '@/app/(qr)/q/_components/types';
import { GET as appleAssociation } from '@/app/.well-known/apple-app-site-association/route';
import { GET as assetLinks } from '@/app/.well-known/assetlinks.json/route';
import { getAndroidAppUrl, GOOGLE_PLAY_APP_URL, storeLinkFor } from '@/lib/store-link';
import { estimateReadyBy } from '@/server/orders/dto';
import { allowedLocale, qrTokenFromPath, qrVenueLanguages } from '@/server/public/qr-locale';

const item = {
  id: 'i1',
  name: { fr: 'Capucin', ar: 'كابوسان', en: 'Capucin coffee' },
  tags: ['popular'],
  allergens: ['milk'],
  variants: [{ id: 'v1', name: 'Grand', nameAr: 'كبير', nameEn: 'Large', priceMillimes: 3500 }],
  options: [
    { id: 'o1', group: 'Lait', name: "Lait d'avoine", nameAr: 'حليب الشوفان', nameEn: 'Oat milk', extraMillimes: 1000, maxSelectable: 1 },
  ],
} as unknown as MenuItemDto;
const salad = { ...item, id: 'i2', tags: ['vegetarian'], allergens: ['nuts'], variants: [], options: [] } as unknown as MenuItemDto;
const menu = { id: 'm1', sections: [{ id: 's1', items: [item, salad] }] } as unknown as MenuDto;

describe('QR menu languages (dashboard setting)', () => {
  it('reads the token from /q/ paths only', () => {
    expect(qrTokenFromPath('/q/abc_-1?x=1')).toBe('abc_-1');
    expect(qrTokenFromPath('/q/abc/order/o1?t=2')).toBe('abc');
    expect(qrTokenFromPath('/v/abc')).toBeNull();
    expect(qrTokenFromPath(null)).toBeNull();
  });

  it('keeps the visitor language when shown, otherwise the first venue language', () => {
    expect(allowedLocale('ar', ['fr', 'ar'])).toBe('ar');
    expect(allowedLocale('en', ['ar', 'fr'])).toBe('ar');
    expect(allowedLocale('en', [])).toBe('en');
    expect(allowedLocale('en', ['xx'])).toBe('en');
  });

  it('looks the venue up by table token and by venue token', async () => {
    const table = await prisma.table.findFirstOrThrow({ include: { venue: true } });
    const before = table.venue.languages;
    await prisma.venue.update({ where: { id: table.venueId }, data: { languages: ['fr', 'ar'] } });
    try {
      expect(await qrVenueLanguages(table.qrToken)).toEqual(['fr', 'ar']);
      expect(await qrVenueLanguages(table.venue.qrToken)).toEqual(['fr', 'ar']);
      expect(await qrVenueLanguages('unknown-token')).toEqual([]);
    } finally {
      await prisma.venue.update({ where: { id: table.venueId }, data: { languages: before } });
    }
  });
});

describe('QR menu details', () => {
  it('uses the public Google Play listing when no deployment override is set', () => {
    vi.stubEnv('NEXT_PUBLIC_ANDROID_APP_URL', '');
    expect(getAndroidAppUrl()).toBe(GOOGLE_PLAY_APP_URL);
  });

  it('prefers a configured Google Play listing URL', () => {
    vi.stubEnv('NEXT_PUBLIC_ANDROID_APP_URL', 'https://play.google.com/store/apps/details?id=example');
    expect(getAndroidAppUrl()).toBe('https://play.google.com/store/apps/details?id=example');
  });

  it('picks dark text on mid-luminance theme colours', () => {
    expect(contrastOn('#CA8A04')).toBe('#1c1917');
    expect(contrastOn('#0891B2')).toBe('#1c1917');
    expect(contrastOn('#7C2D12')).toBe('#ffffff');
  });

  it('shows cart lines in the current language, with the stored text as fallback', () => {
    const line = { itemId: 'i1', variantId: 'v1', optionIds: ['o1'], name: 'Capucin', detail: "Grand · Lait d'avoine" };
    expect(cartLineLabels(line, [menu], 'ar')).toEqual({ name: 'كابوسان', detail: 'كبير · حليب الشوفان' });
    expect(cartLineLabels(line, [menu], 'fr')).toEqual({ name: 'Capucin', detail: "Grand · Lait d'avoine" });
    expect(cartLineLabels({ ...line, itemId: 'gone' }, [menu], 'ar')).toEqual({ name: line.name, detail: line.detail });
    expect(cartLineLabels({ ...line, optionIds: ['gone'] }, [menu], 'ar').detail).toBe(line.detail);
  });

  it('offers and applies diet filters found in the menu', () => {
    expect(availableDietFilters(menu)).toEqual({ tags: ['vegetarian', 'popular'], without: ['milk', 'nuts'] });
    expect(availableDietFilters(null)).toEqual({ tags: [], without: [] });
    expect([item, salad].filter((i) => matchesDiet(i, { tags: ['vegetarian'], without: [] }))).toEqual([salad]);
    expect([item, salad].filter((i) => matchesDiet(i, { tags: [], without: ['nuts'] }))).toEqual([item]);
    expect(matchesDiet(salad, { tags: ['vegetarian'], without: ['nuts'] })).toBe(false);
  });

  it('links to the store of the visitor platform, never an empty href', () => {
    const links = { ios: 'https://apps.apple.com/x', android: 'https://play.google.com/x' };
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)';
    const android = 'Mozilla/5.0 (Linux; Android 15; Pixel 9)';
    expect(storeLinkFor(iphone, links)).toBe(links.ios);
    expect(storeLinkFor(android, links)).toBe(links.android);
    expect(storeLinkFor('Mozilla/5.0 (Windows NT 10.0)', links)).toBe(links.android);
    expect(storeLinkFor(iphone, { ios: '', android: links.android })).toBeNull();
    expect(storeLinkFor(android, { ios: '', android: '' })).toBeNull();
  });

  it('estimates the ready time of ASAP pickups being prepared', () => {
    const acceptedAt = new Date('2026-12-11T12:00:00Z');
    const order = { type: 'pickup', status: 'accepted', pickupAt: null, acceptedAt, venue: { pickupPrepMinutes: 20 } } as const;
    expect(estimateReadyBy(order)?.toISOString()).toBe('2026-12-11T12:20:00.000Z');
    expect(estimateReadyBy({ ...order, type: 'dine_in' })).toBeNull();
    expect(estimateReadyBy({ ...order, status: 'ready' })).toBeNull();
    expect(estimateReadyBy({ ...order, pickupAt: acceptedAt })).toBeNull();
    expect(estimateReadyBy({ ...order, status: 'pending', acceptedAt: null })).toBeNull();
  });
});

describe('universal / app link association files', () => {
  afterEach(() => vi.unstubAllEnvs());
  const sha = Array.from({ length: 32 }, () => 'ab').join(':');

  it('serves the iOS and Android files once the signing identities are configured', async () => {
    vi.stubEnv('IOS_TEAM_ID', 'ABCDE12345');
    vi.stubEnv('ANDROID_SHA256_CERT', `${sha}, not-a-fingerprint`);
    const ios = appleAssociation();
    expect(ios.headers.get('content-type')).toContain('application/json');
    expect(await ios.json()).toEqual({
      applinks: { details: [{ appIDs: ['ABCDE12345.com.ordery.app'], components: [{ '/': '/v/*' }, { '/': '/q/*' }] }] },
    });
    const [statement] = (await assetLinks().json()) as [{ target: Record<string, unknown> }];
    expect(statement.target).toEqual({
      namespace: 'android_app',
      package_name: 'com.ordery.app',
      sha256_cert_fingerprints: [sha.toUpperCase()],
    });
  });

  it('answers 404 while they are not', () => {
    vi.stubEnv('IOS_TEAM_ID', '');
    vi.stubEnv('ANDROID_SHA256_CERT', '');
    expect(appleAssociation().status).toBe(404);
    expect(assetLinks().status).toBe(404);
  });
});
