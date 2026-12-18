import { expect, test, type Page } from '@playwright/test';
import {
  MAIN_VENUE,
  OWNER_PREMIUM,
  baseUrl,
  expectNoHorizontalOverflow,
  signInViaApi,
  useArabic,
} from './support/owner';

test.use({ actionTimeout: 20_000, navigationTimeout: 30_000 });

/**
 * Spec §15 — Arabic renders RTL on the web: the dashboard (menu editor) and the QR web menu use
 * `<html dir="rtl">`, Arabic strings, prices in د.ت, and nothing overflows a 390 px phone screen.
 */
test.use({ viewport: { width: 390, height: 844 }, locale: 'ar-TN' });

/** A price as formatTND renders it in Arabic: `4,500 د.ت`. */
const ARABIC_PRICE = /^\s*\d{1,3},\d{3}\s*د\.ت\s*$/;

async function expectArabicDocument(page: Page): Promise<void> {
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
}

test('the QR web menu renders right-to-left in Arabic on a phone', async ({ page }) => {
  await useArabic(page);
  await page.goto(`/q/${MAIN_VENUE.tableT1Token}`);
  await expectArabicDocument(page);
  await expect(page.getByRole('searchbox', { name: 'ابحث في القائمة' })).toBeVisible();
  await expect(page.getByText(/T1/).first()).toBeVisible();
  const prices = page.getByText(ARABIC_PRICE);
  await expect(prices.first()).toBeVisible();
  expect(await prices.count()).toBeGreaterThan(5);
  // No French currency label leaks into the Arabic menu.
  await expect(page.getByText(/\d,\d{3}\s*DT/)).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
  // Still no overflow once the page is scrolled through (lazy sections, sticky bars).
  await page.mouse.wheel(0, 4000);
  await expectNoHorizontalOverflow(page);
});

test('the dashboard menu editor renders right-to-left in Arabic on a phone', async ({ page }) => {
  await useArabic(page);
  await page.context().addCookies([{ name: 'ordery_venue', value: MAIN_VENUE.id, url: baseUrl() }]);
  await signInViaApi(page, OWNER_PREMIUM.email, OWNER_PREMIUM.password);
  await page.goto('/dashboard/menu');
  await expectArabicDocument(page);
  await expect(page.getByRole('heading', { level: 1, name: 'محرّر القائمة' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'إضافة صنف' }).first()).toBeVisible();
  await expect(page.getByText(/المنتجات: \d+ \/ /)).toBeVisible();
  // Owners edit prices inline: TND mask (4,500) with the Arabic currency symbol, never « DT ».
  const priceInputs = page.getByRole('textbox', { name: /^سعر / });
  await expect(priceInputs.first()).toHaveValue(/^\d{1,3},\d{3}$/);
  expect(await priceInputs.count()).toBeGreaterThan(5);
  expect(await page.getByText('د.ت', { exact: true }).count()).toBeGreaterThanOrEqual(await priceInputs.count());
  await expect(page.getByText('DT', { exact: true })).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
  await page.mouse.wheel(0, 4000);
  await expectNoHorizontalOverflow(page);
});
