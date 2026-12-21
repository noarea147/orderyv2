import { SEED_PASSWORDS } from '@ordery/db/seed-constants';
import { expect, test } from '@playwright/test';
import { samplePng, uniqueSuffix, signInViaApi } from './support/owner';

test.use({ actionTimeout: 45000, navigationTimeout: 60000 });
test('admin publishes a café and invites a new owner who can claim it once', async ({
  page,
  browser,
}) => {
  test.setTimeout(600000);
  const suffix = uniqueSuffix();
  const venueName = 'Café Admin ' + suffix;
  const email = 'merchant.' + suffix + '@e2e.ordery.local';
  await signInViaApi(page, 'admin@ordery.local', SEED_PASSWORDS.admin);
  await page.goto('/admin/venues');
  await page.getByRole('link', { name: 'Créer un établissement' }).click();
  await page.getByLabel('E-mail du propriétaire').fill(email);
  // 3. First venue, with the map pin.
  await expect(
    page.getByRole('textbox', { name: 'Nom de l’établissement', exact: true }),
  ).toBeVisible();
  await page.getByRole('textbox', { name: 'Nom de l’établissement', exact: true }).fill(venueName);
  await page
    .getByRole('group', { name: 'Type d’établissement' })
    .getByRole('button', { name: 'Café', exact: true })
    .click();
  await page.getByRole('combobox', { name: 'Gouvernorat', exact: true }).selectOption('tunis');
  await page.getByRole('combobox', { name: 'Quartier', exact: true }).fill('La Marsa');
  await expect(
    page.getByRole('textbox', { name: 'Ville / délégation', exact: true }),
  ).not.toHaveValue('');
  await page
    .getByRole('textbox', { name: 'Adresse', exact: true })
    .fill('12 avenue Habib Bourguiba');
  // Map pin: tapping the Leaflet map moves the draggable pin and the coordinates follow…
  const latitude = page.getByRole('spinbutton', { name: 'Latitude', exact: true });
  const longitude = page.getByRole('spinbutton', { name: 'Longitude', exact: true });
  await expect(
    page.getByRole('button', { name: 'Déplacez le repère sur votre emplacement exact' }),
  ).toBeAttached();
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
  await page
    .getByRole('group', { name: 'Équipements' })
    .getByRole('button', { name: 'Wi-Fi' })
    .click();

  await page.getByRole('button', { name: 'Créer un établissement' }).click();
  await expect(page).toHaveURL(/\/manage$/, { timeout: 50000 });
  const manage = page.url();
  const trial = page.locator('#premium [role=switch]');
  await trial.click();
  await expect(trial).toHaveAttribute('aria-checked', 'true');
  const tab = (name: string) =>
    page
      .locator('a[href*="?tab=' + name + '"]')
      .first()
      .click();
  await tab('hours');
  await page.getByRole('tabpanel').getByRole('switch').first().click();
  const saved = page.waitForResponse(
    (r) => r.url().endsWith('/hours') && r.request().method() === 'PUT',
  );
  await page.getByRole('button', { name: 'Enregistrer les modifications' }).click();
  expect((await saved).ok()).toBeTruthy();
  await tab('menu');
  await page.getByLabel('Nom de la section').fill('Boissons chaudes');
  await page.getByRole('button', { name: 'Ajouter une section' }).click();
  await page.getByRole('button', { name: 'Ajouter un article' }).first().click();
  const sheet = page.getByRole('dialog');
  await sheet
    .getByLabel(/Nom de l.article/)
    .first()
    .fill('Express');
  await sheet.getByRole('textbox', { name: 'Prix', exact: true }).fill('2,800');
  await sheet.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByText('Express', { exact: true }).first()).toBeVisible();
  await tab('settings');
  // 6. Cover photo (required to publish).
  await page.getByLabel('Photo de couverture', { exact: true }).setInputFiles({
    name: 'cover.png',
    mimeType: 'image/png',
    buffer: await samplePng(),
  });

  await page.getByRole('button', { name: 'Publier mon établissement' }).click();
  await expect(page.getByRole('button', { name: 'Dépublier' })).toBeVisible();
  const publicPath = await page.locator('#publish a[href^="/v/"]').first().getAttribute('href');
  expect(publicPath).toBeTruthy();
  await page.getByRole('button', { name: 'Envoyer par e-mail' }).click();
  await expect(page.getByText('Invitation envoyée.')).toBeVisible();
  await page.goto('/dev/mailbox');
  const mail = await page.locator('pre').filter({ hasText: venueName }).first().textContent();
  const link = mail?.match(/https?:\/\/[^\s]+\/claim-business\/[^\s]+#[a-f0-9]{64}/)?.[0];
  if (!link) throw new Error('No invitation in test mailbox');
  const owner = await browser.newPage({ baseURL: process.env.E2E_BASE_URL, locale: 'fr-FR' });
  owner.setDefaultTimeout(60000);
  await owner.goto(publicPath!);
  await expect(owner.getByRole('heading', { level: 1, name: venueName })).toBeVisible();
  await expect(owner.getByText('Express', { exact: true }).first()).toBeVisible();
  await owner.goto(link);
  await owner.locator('main a[href^="/signup?as=business&next="]').click();
  await owner.getByRole('textbox', { name: 'Nom complet', exact: true }).fill(`Sami Ben ${suffix}`);
  await owner.getByRole('textbox', { name: 'E-mail', exact: true }).fill(email);
  await owner.getByLabel('Mot de passe', { exact: false }).fill('Owner1234!');
  await owner.getByRole('button', { name: 'Référencer mon établissement gratuitement' }).click();

  await owner.getByRole('button', { name: 'Accepter la gestion' }).click();
  await expect(owner).toHaveURL(/\/dashboard/, { timeout: 50000 });
  await expect(owner.getByText(venueName, { exact: true }).first()).toBeVisible();
  await owner.goto(link);
  await owner.getByRole('button', { name: 'Accepter la gestion' }).click();
  await expect(owner.getByText(/Vérifiez que vous utilisez/)).toBeVisible();
  await owner.close();
  await page.goto(manage);
  await expect(page.getByText(email, { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Envoyer par e-mail' })).toHaveCount(0);
  await trial.click();
  await expect(trial).toHaveAttribute('aria-checked', 'false');
  await page
    .locator('#profile')
    .getByRole('textbox', { name: 'Adresse', exact: true })
    .fill('14 avenue Habib Bourguiba');
  const updated = page.waitForResponse(
    (r) => r.request().method() === 'PATCH' && r.url().includes('/biz/venues/'),
  );
  await page
    .locator('#profile')
    .getByRole('button', { name: 'Enregistrer les modifications' })
    .click();
  expect((await updated).ok()).toBeTruthy();
  await page.goto(publicPath!);
  await expect(page.locator('aside').getByText(/14 avenue Habib Bourguiba/)).toBeVisible();
});
