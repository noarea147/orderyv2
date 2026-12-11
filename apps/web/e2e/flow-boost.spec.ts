import { expect, test, type Page } from '@playwright/test';
import { ACCOUNTS, apiJson, mockNow, nowHeader, selectVenue, signIn } from './support/flow';

/** A Tunis venue of owner1 (premium) with no boost in the seed. */
const VENUE = {
  id: 'seed_venue_09',
  name: 'Café El Bahr',
  governorate: 'tunis',
  neighborhood: 'La Marsa',
} as const;
/** Another owner1 venue, outside Tunis, used to spend the premium plan's free monthly boost. */
const PERK_VENUE = { id: 'seed_venue_27', governorate: 'manouba', neighborhood: 'Denden' } as const;

interface HomeFeed {
  featured: Array<{ id: string; name: string; sponsored: boolean; boostId: string | null }>;
}

/**
 * Spec §15 — E2E 4: the owner buys a 7-day `featured_home` boost through the Konnect mock; the
 * venue is featured with a "Sponsorisé" label on the home feed of its area, and no longer once the
 * (mocked) clock is past the end of the boost.
 */
test('a paid 7-day featured_home boost shows as Sponsorisé on the home feed until it ends', async ({
  page,
}) => {
  await signIn(page, ACCOUNTS.owner1);
  await selectVenue(page.context(), VENUE.id);

  // Premium plans get one free 7-day featured_home boost a month: spend it elsewhere first, so the
  // boost bought below goes through the Konnect payment.
  const perk = await apiJson<{
    boost: { status: string; priceMillimes: number };
    payment: unknown;
  }>(page.request, 'POST', '/biz/boosts', {
    data: {
      venueId: PERK_VENUE.id,
      type: 'featured_home',
      scope: {
        kind: 'neighborhood',
        governorate: PERK_VENUE.governorate,
        neighborhood: PERK_VENUE.neighborhood,
      },
      durationDays: 7,
    },
  });
  expect(perk.payment).toBeNull();
  expect(perk.boost).toMatchObject({ status: 'active', priceMillimes: 0 });

  // Not featured before the purchase.
  expect(await featuredIds(page)).not.toContain(VENUE.id);

  // ── Buy flow: featured_home (default), neighborhood La Marsa, 7 days ───────────────────────
  await page.goto('/dashboard/boosts');
  await expect(page.getByRole('heading', { name: 'Booster mon établissement' })).toBeVisible();
  await expect(page.getByRole('radio', { name: /À la une sur l’accueil/ })).toBeChecked();
  await expect(
    page.getByRole('radio', { name: `Mon quartier (${VENUE.neighborhood})` }),
  ).toBeChecked();
  await page.getByRole('button', { name: /^7 jours/ }).click();
  await expect(page.getByRole('button', { name: /^7 jours/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const pay = page.getByRole('button', { name: /^Payer \d/ });
  await expect(pay).toBeEnabled();
  await pay.click();

  // ── Konnect mock hosted page → back to the boost results ───────────────────────────────────
  await expect(page).toHaveURL(/\/dev\/konnect\//);
  // The page drops `?payment=…` as soon as it has shown the toast: listen before clicking.
  await Promise.all([
    page.waitForURL(/\/dashboard\/boosts\/[^/?]+\?.*payment=success/, { waitUntil: 'commit' }),
    page.getByTestId('mock-pay').click(),
  ]);
  const boostId = new URL(page.url()).pathname.split('/').pop() ?? '';

  // ── Home feed (API) for the venue's area: featured and labelled sponsored ──────────────────
  const feed = await home(page);
  const card = feed.featured.find((v) => v.id === VENUE.id);
  expect(card).toMatchObject({ sponsored: true, boostId });

  // ── Landing page ("À la une — Tunis"): the card carries the "Sponsorisé" badge ──────────────
  await page.goto('/');
  const featured = page.getByRole('region', { name: /À la une/ });
  const venueCard = featured.getByRole('article').filter({ hasText: VENUE.name });
  await expect(venueCard).toBeVisible();
  await expect(venueCard.getByText('Sponsorisé', { exact: true })).toBeVisible();

  // ── 8 days later (mocked clock): the boost has ended ───────────────────────────────────────
  const later = new Date(Date.now() + 8 * 24 * 3600 * 1000);
  expect(await featuredIds(page, later)).not.toContain(VENUE.id);
  await mockNow(page.context(), later);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(
    page.getByRole('article').filter({ hasText: VENUE.name }).filter({ hasText: 'Sponsorisé' }),
  ).toHaveCount(0);
  await mockNow(page.context(), null);
});

async function home(page: Page, at?: Date): Promise<HomeFeed> {
  const query = new URLSearchParams({
    governorate: VENUE.governorate,
    neighborhood: VENUE.neighborhood,
  });
  return apiJson<HomeFeed>(
    page.request,
    'GET',
    `/home?${query}`,
    at ? { headers: nowHeader(at) } : {},
  );
}

async function featuredIds(page: Page, at?: Date): Promise<string[]> {
  return (await home(page, at)).featured.map((v) => v.id);
}
