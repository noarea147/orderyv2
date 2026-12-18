import { expect, test } from '@playwright/test';

test('health endpoint reports a reachable database', async ({ request }) => {
  const response = await request.get('/api/health');
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ status: 'ok', db: true });
});

test('landing page renders in French with the public shell', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('banner')).toBeVisible();
  await expect(page.getByRole('contentinfo')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Disponible sur Google Play' }).first()).toHaveAttribute(
    'href',
    'https://play.google.com/store/apps/details?id=com.ordery.app',
  );
  await expect(page.getByRole('link', { name: 'Disponible sur Google Play' }).nth(1)).toHaveAttribute(
    'href',
    'https://play.google.com/store/apps/details?id=com.ordery.app',
  );
});

test('the dashboard sends guests to the login page', async ({ page }) => {
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login\?next=%2Fdashboard/);
});

test('the OpenAPI document lists the core routes', async ({ request }) => {
  const response = await request.get('/api/v1/openapi.json');
  expect(response.status()).toBe(200);
  const doc = (await response.json()) as { paths: Record<string, unknown> };
  expect(Object.keys(doc.paths)).toEqual(expect.arrayContaining(['/api/v1/me', '/api/v1/uploads']));
});
