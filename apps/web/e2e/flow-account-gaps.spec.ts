import { expect, test } from '@playwright/test';
import { ACCOUNTS, DEMO_VENUE, apiJson, baseUrl, mockNow, nowHeader, openInstant, originHeaders, signIn } from './support/flow';

test('forgot password: link from the login page, email, new password, used once', async ({ page, browser }) => {
  const email = `reset-${Date.now()}@ordery.test`;
  const signUp = await page.request.post('/api/v1/auth/sign-up/email', {
    data: { name: 'Rania', email, password: 'old-password-1', locale: 'fr' },
    headers: originHeaders(),
  });
  expect(signUp.ok()).toBe(true);

  // Another device, signed out.
  const context = await browser.newContext({ locale: 'fr-FR' });
  try {
    const guest = await context.newPage();
    await guest.goto('/login');
    await guest.getByRole('link', { name: 'Mot de passe oublié ?' }).click();
    await expect(guest).toHaveURL(/\/forgot-password$/);
    await guest.getByLabel('E-mail').fill(email);
    await guest.getByRole('button', { name: 'Envoyer le lien' }).click();
    await expect(guest.getByTestId('forgot-sent')).toContainText(email);

    await guest.goto('/dev/mailbox');
    const mail = guest.getByTestId('dev-email').filter({ hasText: email }).first();
    const link = /https?:\/\/\S+\/reset-password\/\S+/.exec((await mail.locator('pre').textContent()) ?? '')?.[0];
    expect(link).toBeTruthy();

    await guest.goto(link as string);
    await expect(guest).toHaveURL(/\/reset-password\?token=/);
    await guest.getByLabel('Nouveau mot de passe').fill('new-password-2');
    await guest.getByLabel('Confirmer le mot de passe').fill('different-3');
    await guest.getByRole('button', { name: 'Enregistrer le mot de passe' }).click();
    await expect(guest.getByText('Les deux mots de passe sont différents')).toBeVisible();
    await guest.getByLabel('Confirmer le mot de passe').fill('new-password-2');
    await guest.getByRole('button', { name: 'Enregistrer le mot de passe' }).click();
    await expect(guest.getByTestId('reset-done')).toBeVisible();

    await signIn(context, { email, password: 'new-password-2' });
    // The first device was signed out, and the link is spent.
    expect((await page.request.get('/api/v1/me')).status()).toBe(401);
    await guest.goto(link as string);
    await expect(guest.getByTestId('reset-invalid')).toBeVisible();
  } finally {
    await context.close();
  }
});

test('order again from the QR order page: names in the customer language, changes shown before the cart is filled', async ({
  page,
  request,
  browser,
}) => {
  const at = await openInstant(request, DEMO_VENUE.slug);
  await mockNow(page.context(), at);
  await page.context().addCookies([{ name: 'ordery_locale', value: 'en', url: baseUrl() }]);

  const order = await apiJson<{ id: string; accessToken: string }>(request, 'POST', '/orders', {
    status: 201,
    headers: { ...nowHeader(at), 'idempotency-key': `reorder-${Date.now()}` },
    data: {
      venueId: DEMO_VENUE.id,
      type: 'dine_in',
      qrToken: DEMO_VENUE.tableT1.token,
      paymentMethod: 'cash',
      guestName: 'Amira',
      guestPhone: '+216 22 123 456',
      items: [
        { itemId: 'seed_item_01_cappuccino', variantId: 'seed_var_01_cappuccino_2', optionIds: ['seed_opt_01_cappuccino_1'], qty: 1 },
        { itemId: 'seed_item_01_express', qty: 2 },
      ],
    },
  });
  await apiJson(request, 'POST', `/orders/${order.id}/cancel?token=${order.accessToken}`, { headers: nowHeader(at) });

  const owner = await browser.newContext();
  await signIn(owner, ACCOUNTS.owner1);
  const setAvailable = (available: boolean) =>
    apiJson(owner.request, 'PATCH', '/biz/items/seed_item_01_express', { data: { available } });
  await setAvailable(false);
  try {
    await page.goto(`/q/${DEMO_VENUE.tableT1.token}/order/${order.id}?t=${order.accessToken}`);
    await expect(page.getByText('Oat milk')).toBeVisible();
    await page.getByTestId('order-again').click();
    const changes = page.getByTestId('reorder-changes');
    await expect(changes).toContainText('is sold out');
    await page.getByTestId('reorder-continue').click();
    await expect(page).toHaveURL(new RegExp(`/q/${DEMO_VENUE.tableT1.token}$`));
    await page.getByTestId('view-cart').click();
    const cart = page.getByRole('dialog');
    await expect(cart).toContainText('Cappuccino');
    await expect(cart).toContainText('Oat milk');
  } finally {
    await setAvailable(true);
    await owner.close();
  }
});

test('the owner downloads the invoice of a paid boost', async ({ page }) => {
  await signIn(page, ACCOUNTS.owner1);
  await page.goto('/dashboard/billing');
  const link = page.getByRole('link', { name: /^Télécharger la facture TWL-/ }).first();
  const [download] = await Promise.all([page.waitForEvent('download'), link.click()]);
  expect(download.suggestedFilename()).toMatch(/^TWL-\d{6}-.+\.pdf$/);
});

test('a status of the admin dashboard opens the filtered physical menu queue', async ({ page }) => {
  await signIn(page, ACCOUNTS.admin);
  await page.goto('/admin');
  await page.locator('a[href="/admin/physical-orders?status=in_production"]').click();
  await expect(page).toHaveURL(/status=in_production/);
  await expect(page.locator('main select').first()).toHaveValue('in_production');
});

test('the venue form lists what the admin catalog holds', async ({ page, browser }) => {
  const admin = await browser.newContext();
  await signIn(admin, ACCOUNTS.admin);
  const hood = await apiJson<{ id: string }>(admin.request, 'POST', '/admin/content/neighborhoods', {
    data: { governorate: 'tunis', city: 'Tunis', name: 'Quartier E2E', lat: 36.8, lng: 10.18 },
  });
  try {
    await signIn(page, ACCOUNTS.owner1);
    await page.context().addCookies([{ name: 'ordery_venue', value: DEMO_VENUE.id, url: baseUrl() }]);
    await page.goto('/dashboard/settings');
    await expect(page.locator('datalist option[value="Quartier E2E"]')).toHaveCount(1);
  } finally {
    await apiJson(admin.request, 'DELETE', `/admin/content/neighborhoods/${hood.id}`);
    await admin.close();
  }
});
