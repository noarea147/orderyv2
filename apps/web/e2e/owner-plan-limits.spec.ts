import { expect, test } from '@playwright/test';
import { addItemsViaApi, apiCall, createFreeOwnerWithVenue } from './support/owner';

test.use({ actionTimeout: 20_000, navigationTimeout: 30_000 });

/**
 * Plan limits (spec §6.10): a free-plan owner cannot go past 60 items nor turn ordering on. The
 * server enforces both (402) and the dashboard shows a readable message, not a crash.
 */
test.describe('free plan limits', () => {
  test('the 61st item is refused by the server and the editor explains why', async ({ page }) => {
    test.setTimeout(150_000);
    const { sectionId } = await createFreeOwnerWithVenue(page);
    await addItemsViaApi(page.request, sectionId, 59);

    await page.goto('/dashboard/menu');
    await expect(page.getByText('Articles : 59 / 60')).toBeVisible();

    // Open the "new item" sheet while one seat is left…
    await page.getByRole('button', { name: 'Ajouter un article' }).first().click();
    const sheet = page.getByRole('dialog');
    await expect(sheet).toBeVisible();
    await sheet.getByRole('textbox', { name: 'Nom de l’article (Français)', exact: true }).fill('Citronnade');
    await sheet.getByRole('textbox', { name: 'Prix', exact: true }).fill('4,500');

    // …another device takes the last seat before this one saves.
    await addItemsViaApi(page.request, sectionId, 1, 'Depuis la tablette');
    await sheet.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await expect(sheet.getByRole('alert')).toHaveText('La limite de votre offre est atteinte');
    await expect(sheet).toBeVisible();
    await expect(page.getByText(/Application error|Erreur de l’application/)).toHaveCount(0);

    // The API itself refuses with the plan-limit envelope.
    const refused = await apiCall<{ error: { code: string; details: { limit: number; current: number } } }>(
      page.request,
      'POST',
      '/biz/items',
      { sectionId, name: { fr: 'Une de trop' }, priceMillimes: 1000 },
      402,
    );
    expect(refused.body.error.code).toBe('PLAN_LIMIT');
    expect(refused.body.error.details).toMatchObject({ limit: 60, current: 60 });

    // After a reload the editor shows the limit and blocks adding.
    await page.reload();
    await expect(page.getByText('Articles : 60 / 60')).toBeVisible();
    await expect(page.getByText('Votre offre autorise 60 articles. Passez à l’offre supérieure pour en ajouter.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Ajouter un article' }).first()).toBeDisabled();
  });

  test('ordering cannot be turned on without a paid plan', async ({ page }) => {
    const { venue } = await createFreeOwnerWithVenue(page);

    await page.goto('/dashboard/settings#ordering');
    const ordering = page.locator('#ordering');
    await expect(ordering.getByText('La commande est incluse dans l’offre Pro')).toBeVisible();
    await expect(ordering.getByRole('switch', { name: 'Accepter les commandes' })).toBeDisabled();
    await expect(ordering.getByRole('link', { name: 'Voir les offres' })).toHaveAttribute('href', '/dashboard/billing');

    // The order board explains the plan instead of showing an empty board.
    await page.goto('/dashboard/orders');
    await expect(page.getByText('La commande est incluse dans l’offre Pro').first()).toBeVisible();

    // Server-side: forcing it through the API is refused with PLAN_FEATURE.
    for (const field of ['acceptOrders', 'acceptPickup'] as const) {
      const refused = await apiCall<{ error: { code: string } }>(
        page.request,
        'PATCH',
        `/biz/venues/${venue.id}/settings`,
        { [field]: true },
        402,
      );
      expect(refused.body.error.code).toBe('PLAN_FEATURE');
    }
    // Settings that do not need the feature still save.
    await apiCall(page.request, 'PATCH', `/biz/venues/${venue.id}/settings`, { pickupPrepMinutes: 20 }, 200);
  });
});
