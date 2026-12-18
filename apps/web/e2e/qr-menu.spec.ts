import { expect, test } from '@playwright/test';
import { ACCOUNTS, DEMO_VENUE, apiJson, baseUrl, mockNow, openInstant, signIn } from './support/flow';

const url = `/q/${DEMO_VENUE.tableT1.token}`;

test('QR menu only speaks the languages the venue shows', async ({ browser, page }) => {
  const owner = await browser.newContext();
  const show = (languages: string[]) =>
    apiJson(owner.request, 'PATCH', `/biz/venues/${DEMO_VENUE.id}/settings`, { data: { languages }, status: 200 });
  await signIn(owner, ACCOUNTS.owner1);
  await show(['ar', 'fr']);
  try {
    // An English visitor falls back to the venue's first language, direction included.
    await page.context().addCookies([{ name: 'ordery_locale', value: 'en', url: baseUrl() }]);
    await page.goto(url);
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await page.getByRole('banner').getByRole('button').first().click();
    await expect(page.getByRole('menuitemradio')).toHaveCount(2);
    await expect(page.getByRole('menuitemradio', { name: 'English' })).toHaveCount(0);
  } finally {
    await show(['fr', 'ar', 'en']);
    await owner.close();
  }
});

test('cart lines follow the language, filters narrow the menu, the page stays light', async ({ page, request }) => {
  await mockNow(page.context(), await openInstant(request, DEMO_VENUE.slug));
  const response = await page.goto(url);
  const html = (await response?.text()) ?? '';
  // Back-office strings are not inlined, and the app link never reloads the page.
  expect(html).not.toContain('swapGuide');
  expect(html).not.toContain('impersonate');
  expect(html).not.toContain('href=""');

  const carteTab = page.getByRole('tab', { name: /^Carte/ });
  if (await carteTab.isVisible()) await carteTab.click();

  const items = page.getByTestId('menu-item');
  const all = await items.count();
  await page.getByTestId('diet-filters-toggle').click();
  const chips = page.getByRole('group', { name: 'Filtrer' }).getByRole('button');
  await chips.filter({ hasText: /^Sans / }).first().click();
  await expect(page.getByText('demandez confirmation au personnel')).toBeVisible();
  expect(await items.count()).toBeLessThan(all);
  await chips.filter({ hasText: /^Sans / }).first().click();
  await expect(items).toHaveCount(all);

  await items.filter({ hasText: 'Cappuccino' }).first().click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('radio', { name: "Lait d'avoine" }).check();
  await sheet.getByTestId('add-to-cart').click();
  await expect(sheet).toBeHidden();

  // Same cart, opened again in Arabic: no French left in the line.
  await page.context().addCookies([{ name: 'ordery_locale', value: 'ar', url: page.url() }]);
  await page.reload();
  await page.getByTestId('view-cart').click();
  const line = page.getByRole('dialog').getByRole('listitem').first();
  await expect(line).toBeVisible();
  await expect(line).not.toContainText('Cappuccino');
  await expect(line).not.toContainText("Lait d'avoine");
});

test('a signed-in visitor of /login or /signup is never redirected off-site', async ({ page }) => {
  await signIn(page, ACCOUNTS.owner1);
  for (const path of ['/login', '/signup']) {
    await page.goto(`${path}?next=%2F%09%2Fevil.example`);
    expect(new URL(page.url()).origin).toBe(new URL(baseUrl()).origin);
  }
});
