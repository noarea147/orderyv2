import { expect, test } from '@playwright/test';
import { samplePng, uniqueSuffix } from './support/owner';

test.use({ actionTimeout: 20_000, navigationTimeout: 30_000 });

/**
 * Spec §15 — E2E 1: an owner signs up, onboards (business, venue with a map pin, hours, a menu
 * section with priced items), publishes, and the venue shows up in /explore and at /v/<slug>.
 */
test('an owner signs up, onboards, publishes and the venue is public', async ({ page }) => {
  test.setTimeout(180_000);
  const suffix = uniqueSuffix();
  const venueName = `Café Onboarding ${suffix}`;
  const email = `owner.${suffix}@e2e.ordery.local`;

  // 1. Business sign-up.
  await page.goto('/signup?as=business');
  await expect(page.getByRole('radio', { name: 'Pour les professionnels' })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('textbox', { name: 'Nom complet', exact: true }).fill(`Sami Ben ${suffix}`);
  await page.getByRole('textbox', { name: 'E-mail', exact: true }).fill(email);
  await page.getByLabel('Mot de passe', { exact: false }).fill('Owner1234!');
  await page.getByRole('button', { name: 'Référencer mon établissement gratuitement' }).click();
  await expect(page).toHaveURL(/\/dashboard\/onboarding/);

  // 2. Business info.
  await page.getByRole('textbox', { name: 'Nom affiché', exact: true }).fill(`Onboarding ${suffix}`);
  await page.getByRole('textbox', { name: 'Raison sociale', exact: true }).fill(`SARL Onboarding ${suffix}`);
  await page.getByRole('textbox', { name: 'Téléphone', exact: true }).fill('71 234 567');
  await page.getByRole('button', { name: 'Continuer' }).click();

  // 3. First venue, with the map pin.
  await expect(page.getByRole('textbox', { name: 'Nom de l’établissement', exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: 'Nom de l’établissement', exact: true }).fill(venueName);
  await page.getByRole('group', { name: 'Type d’établissement' }).getByRole('button', { name: 'Café', exact: true }).click();
  await page.getByRole('combobox', { name: 'Gouvernorat', exact: true }).selectOption('tunis');
  await page.getByRole('combobox', { name: 'Quartier', exact: true }).fill('La Marsa');
  await expect(page.getByRole('textbox', { name: 'Ville / délégation', exact: true })).not.toHaveValue('');
  await page.getByRole('textbox', { name: 'Adresse', exact: true }).fill('12 avenue Habib Bourguiba');
  // Map pin: tapping the Leaflet map moves the draggable pin and the coordinates follow…
  const latitude = page.getByRole('spinbutton', { name: 'Latitude', exact: true });
  const longitude = page.getByRole('spinbutton', { name: 'Longitude', exact: true });
  await expect(page.getByRole('button', { name: 'Déplacez le repère sur votre emplacement exact' })).toBeAttached();
  const before = await latitude.inputValue();
  const map = page.locator('.leaflet-container');
  const box = await map.boundingBox();
  if (!box) throw new Error('the map is not rendered');
  // Away from the pin (centre) and the zoom buttons (top start corner).
  await map.click({ position: { x: box.width * 0.75, y: box.height * 0.7 } });
  await expect(latitude).not.toHaveValue(before);
  // …and the coordinate inputs (keyboard alternative) set the exact spot.
  await latitude.fill('36.878123');
  await longitude.fill('10.324456');
  await latitude.blur();
  await expect(latitude).toHaveValue('36.878123');
  await page.getByRole('textbox', { name: 'Téléphone', exact: true }).fill('+216 71 234 567');
  await page.getByRole('group', { name: 'Équipements' }).getByRole('button', { name: 'Wi-Fi' }).click();
  await page.getByRole('button', { name: 'Créer mon établissement' }).click();
  await expect(page).toHaveURL(/step=hours/);

  // 4. Weekly hours (defaults 07:00–23:00 every day).
  await expect(page.getByRole('button', { name: 'Continuer' })).toBeEnabled();
  await page.getByRole('button', { name: 'Continuer' }).click();

  // 5. Menu: a section and two priced items through the quick editor.
  await page.getByRole('textbox', { name: 'Nom de la section', exact: true }).fill('Boissons chaudes');
  await page.getByRole('textbox', { name: 'Nom de l’article', exact: true }).fill('Express');
  await page.getByRole('textbox', { name: 'Prix', exact: true }).fill('2,800');
  await page.getByRole('button', { name: 'Ajouter un article' }).click();
  await expect(page.getByText('1 article')).toBeVisible();
  // The new section is now selected: the next item goes in it.
  await expect(page.getByRole('combobox', { name: 'Section', exact: true })).toHaveValue(/.+/);
  await page.getByRole('textbox', { name: 'Nom de l’article', exact: true }).fill('Capucin');
  await page.getByRole('textbox', { name: 'Prix', exact: true }).fill('3,5');
  await page.getByRole('button', { name: 'Ajouter un article' }).click();
  await expect(page.getByText('2 articles')).toBeVisible();
  const preview = page.locator('li', { hasText: 'Capucin' });
  await expect(preview).toContainText('3,500 DT');
  await page.getByRole('button', { name: 'Continuer' }).click();

  // 6. Cover photo (required to publish).
  await page.getByLabel('Photo de couverture', { exact: true }).setInputFiles({
    name: 'cover.png',
    mimeType: 'image/png',
    buffer: await samplePng(),
  });
  await expect(page.getByRole('button', { name: 'Continuer' })).toBeVisible();
  await page.getByRole('button', { name: 'Continuer' }).click();

  // 7. Preview + publish.
  const publish = page.getByRole('button', { name: 'Publier mon établissement' });
  await expect(publish).toBeEnabled();
  await publish.click();
  await expect(page.getByText('Votre établissement est en ligne !').first()).toBeVisible();

  // The venue is searchable in /explore…
  await page.goto('/explore');
  const search = page.getByRole('searchbox', { name: /Rechercher/ });
  await search.fill(venueName);
  await search.press('Enter');
  await expect(page).toHaveURL(/[?&]q=/);
  const result = page.getByRole('link', { name: venueName });
  await expect(result.first()).toBeVisible();
  const href = await result.first().getAttribute('href');
  expect(href).toMatch(/^\/v\/[a-z0-9-]+$/);

  // …and has its public page with the menu and the right prices.
  await page.goto(href!);
  await expect(page.getByRole('heading', { level: 1, name: venueName })).toBeVisible();
  await expect(page.getByText('Boissons chaudes').first()).toBeVisible();
  const express = page.getByRole('listitem').filter({ hasText: 'Express' }).first();
  await expect(express).toContainText(/2,800\s*DT/);
  const capucin = page.getByRole('listitem').filter({ hasText: 'Capucin' }).first();
  await expect(capucin).toContainText(/3,500\s*DT/);
});
