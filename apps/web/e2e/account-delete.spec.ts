import { expect, test } from '@playwright/test';
import { API, originHeaders } from './support/flow';
import { apiCall, createFreeOwnerWithVenue, uniqueSuffix, useArabic } from './support/owner';

test.use({ actionTimeout: 20_000, navigationTimeout: 30_000 });

/**
 * Public account-deletion page (`/account/delete`, the URL given to Google Play): readable without
 * an account, linked from the footer and the privacy policy, and a signed-in customer can delete
 * their account from it.
 */
test('guest: the page explains deletion and links to the login', async ({ page }) => {
  await page.goto('/legal/privacy');
  await page.getByRole('link', { name: 'Comment supprimer votre compte et vos données' }).click();
  await expect(page).toHaveURL(/\/account\/delete$/);

  await expect(page.getByRole('heading', { level: 1, name: 'Supprimer votre compte' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Ce qui est supprimé' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Ce qui est conservé, et pourquoi' })).toBeVisible();
  await expect(page.getByText('« Utilisateur supprimé »')).toBeVisible();
  await expect(page.getByRole('link', { name: 'support@ordery.app' })).toHaveAttribute('href', 'mailto:support@ordery.app');
  await expect(page.getByRole('contentinfo').getByRole('link', { name: 'Supprimer mon compte' })).toHaveAttribute(
    'href',
    '/account/delete',
  );
  const login = page.getByTestId('account-delete-login');
  await expect(login).toHaveAttribute('href', '/login?next=%2Faccount%2Fdelete');
  await expect(page.getByRole('button', { name: 'Supprimer mon compte' })).toHaveCount(0);

  await login.click();
  await expect(page).toHaveURL(/\/login\?next=%2Faccount%2Fdelete$/);
});

test('arabic: the page renders right-to-left', async ({ page }) => {
  await useArabic(page);
  await page.goto('/account/delete');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('heading', { level: 1, name: 'حذف حسابك' })).toBeVisible();
});

test('a customer signs up, deletes the account from the page and can no longer sign in', async ({ page, browser }) => {
  const suffix = uniqueSuffix();
  const email = `delete.${suffix}@e2e.tawla.local`;
  const password = 'Delete1234!';

  await page.goto('/signup?next=%2Faccount%2Fdelete');
  await expect(page.getByRole('radio', { name: 'Explorer les adresses' })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('textbox', { name: 'Nom complet', exact: true }).fill(`Yasmine ${suffix}`);
  await page.getByRole('textbox', { name: 'E-mail', exact: true }).fill(email);
  await page.getByLabel('Mot de passe', { exact: false }).fill(password);
  await page.getByRole('button', { name: 'S’inscrire' }).click();
  await expect(page).toHaveURL(/\/account\/delete$/);
  expect((await page.request.get(`${API}/me`)).status()).toBe(200);

  await expect(page.getByText(`Vous êtes connecté en tant que Yasmine ${suffix}.`)).toBeVisible();
  await page.getByRole('button', { name: 'Supprimer mon compte' }).click();
  // Nothing happens before the explicit confirmation; cancelling goes back.
  await expect(page.getByRole('alertdialog')).toContainText('Supprimer définitivement votre compte ?');
  await page.getByRole('button', { name: 'Annuler' }).click();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  expect((await page.request.get(`${API}/me`)).status()).toBe(200);

  await page.getByRole('button', { name: 'Supprimer mon compte' }).click();
  await page.getByRole('button', { name: 'Oui, supprimer mon compte' }).click();
  await expect(page.getByTestId('account-deleted')).toContainText('Votre compte a été supprimé');
  expect((await page.request.get(`${API}/me`)).status()).toBe(401);

  // After a reload the page shows the signed-out state again.
  await page.reload();
  await expect(page.getByTestId('account-delete-login')).toBeVisible();

  // The credentials no longer work, through the API or the login form.
  const signIn = await page.request.post(`${API}/auth/sign-in/email`, {
    data: { email, password },
    headers: originHeaders(),
  });
  expect(signIn.ok()).toBe(false);

  const context = await browser.newContext({ locale: 'fr-FR' });
  try {
    const guest = await context.newPage();
    await guest.goto('/login');
    await guest.getByRole('textbox', { name: 'E-mail', exact: true }).fill(email);
    await guest.getByLabel('Mot de passe', { exact: false }).fill(password);
    await guest.getByRole('button', { name: 'Se connecter', exact: true }).click();
    await expect(guest.getByText('E-mail ou mot de passe incorrect')).toBeVisible();
    expect((await guest.request.get(`${API}/me`)).status()).toBe(401);
  } finally {
    await context.close();
  }
});

test('an owner deletes the business from the page (typing its name), then the account', async ({ page }) => {
  const { venue } = await createFreeOwnerWithVenue(page);
  const business = (await apiCall<{ items: { id: string; displayName: string }[] }>(page.request, 'GET', '/biz/businesses', undefined, 200)).body.items[0]!;

  await page.goto('/account/delete');
  await expect(page.getByText('Supprimez d’abord votre entreprise', { exact: true })).toBeVisible();
  // No account button while the business exists.
  await expect(page.getByRole('button', { name: 'Supprimer mon compte' })).toHaveCount(0);
  const confirm = page.getByRole('button', { name: 'Supprimer cette entreprise' });
  await expect(confirm).toBeDisabled();
  await page.getByRole('textbox', { name: 'Nom de l’entreprise' }).fill(business.displayName);
  await confirm.click();

  // The page comes back with the account button; the venue is gone with the business.
  await expect(page.getByRole('button', { name: 'Supprimer mon compte' })).toBeVisible();
  expect((await page.request.get(`${API}/biz/venues/${venue.id}`)).status()).toBe(404);
  await page.getByRole('button', { name: 'Supprimer mon compte' }).click();
  await page.getByRole('button', { name: 'Oui, supprimer mon compte' }).click();
  await expect(page.getByTestId('account-deleted')).toBeVisible();
  expect((await page.request.get(`${API}/me`)).status()).toBe(401);
});
