import { expect, test, type Locator, type Page } from '@playwright/test';
import { ACCOUNTS, apiJson, expectPdf, selectVenue, signIn } from './support/flow';

/** owner1's Le Comptoir du Lac: 32 items (fits a 60-price wall board), no physical menu in the seed. */
const VENUE = { id: 'seed_venue_03', name: 'Le Comptoir du Lac' } as const;
/** Price changed after the menu is printed: 4,700 → 5,000 DT. */
const ITEM = { name: 'Citronnade', oldPrice: '4,700', newPrice: '5,000' } as const;

/**
 * Spec §15 — E2E 5: the owner orders a printed wall menu (wizard → proof PDFs → approve → Konnect),
 * the admin ships it; a price change makes it "Out of sync", the Swap Guide lists the tile swaps
 * and "I updated the physical menu" brings it back in sync.
 */
test('physical wall menu: order, proof PDFs, payment, fulfilment, then Swap Guide after a price change', async ({
  browser,
  page,
}) => {
  test.setTimeout(240_000);
  await signIn(page, ACCOUNTS.owner1);
  await selectVenue(page.context(), VENUE.id);

  // ── Wizard ───────────────────────────────────────────────────────────────────────────────────
  await page.goto('/dashboard/physical-menu/new');
  await page.getByRole('radio', { name: /Tableau mural Classique/ }).click();
  await expect(page.getByRole('radio', { name: /Tableau mural Classique/ })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  const next = page.getByRole('button', { name: 'Suivant' });
  await next.click();

  // Content: the whole menu is selected by default — 33 prices (orange juice has 2 sizes) is too
  // many for an A2 board; leaving the pastries out (9 items) makes it fit.
  await expect(page.getByText('32 articles sélectionnés', { exact: false })).toBeVisible();
  await expect(page.getByText(/Trop d’articles \(33 \/ \d+\)/)).toBeVisible();
  await expect(next).toBeDisabled();
  await page.getByRole('checkbox', { name: 'Pâtisseries & desserts' }).click();
  await expect(page.getByText('23 articles sélectionnés', { exact: false })).toBeVisible();
  await expect(page.getByText(/Ça rentre \(24 \/ \d+ articles\)/)).toBeVisible();
  await expect(next).toBeEnabled();
  await next.click();

  // Style (defaults) → material & quantity.
  await expect(page.getByRole('group', { name: 'Polices' })).toBeVisible();
  await next.click();
  await page.getByRole('button', { name: 'A2', exact: true }).click();
  await page.getByRole('radio', { name: /Panneau PVC \/ Forex/ }).check();
  await expect(page.getByLabel('Quantité')).toHaveValue('1');
  await expect(next).toBeEnabled();
  await next.click();

  // Digit kit summary, then generate the proof.
  await expect(page.getByRole('heading', { name: 'Votre kit de chiffres' })).toBeVisible();
  await expect(page.getByText(/Il vous faut \d+ × « \d »/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Générer mon BAT' }).click();

  // ── Proof: both PDFs are generated and downloadable ─────────────────────────────────────────
  await expect(page).toHaveURL(/\/dashboard\/physical-menu\/(?!new)[^/?]+$/);
  const orderId = new URL(page.url()).pathname.split('/').pop() ?? '';
  await expect(page.getByRole('heading', { name: 'Vérifiez votre épreuve' })).toBeVisible();
  const download = page.getByRole('link', { name: 'Télécharger' });
  const menuPdf = await download.getAttribute('href');
  expect(menuPdf).toContain('/menu.pdf');
  await expectPdf(page.request, menuPdf ?? '');
  await page.getByRole('tab', { name: 'Planche de chiffres' }).click();
  await expect(download).toHaveAttribute('href', /\/tiles\.pdf$/);
  await expectPdf(page.request, (await download.getAttribute('href')) ?? '');

  await page.getByRole('button', { name: 'Approuver l’épreuve' }).click();
  await expect(page.getByText(/Épreuve approuvée le/)).toBeVisible();

  // ── Shipping + Konnect (mock) ───────────────────────────────────────────────────────────────
  await page.getByLabel('Destinataire').fill('Sami Ben Youssef');
  await page.getByLabel('Téléphone').fill('+216 20 100 101');
  await page.getByLabel('Gouvernorat').selectOption('tunis');
  await page.getByLabel('Ville').fill('Tunis');
  await page.getByLabel('Adresse').fill('Rue du Lac Biwa, Les Berges du Lac 1');
  await page.getByRole('radio', { name: /Payer en ligne \(Konnect\)/ }).check();
  await page.getByRole('button', { name: /^Payer \d/ }).click();
  await expect(page).toHaveURL(/\/dev\/konnect\//);
  // The page drops `?payment=…` as soon as it has shown the toast: listen before clicking.
  await Promise.all([
    page.waitForURL(new RegExp(`/dashboard/physical-menu/${orderId}\\?.*payment=success`), { waitUntil: 'commit' }),
    page.getByTestId('mock-pay').click(),
  ]);
  await expect(
    page.getByText('Paiement reçu — la production démarre bientôt.', { exact: true }),
  ).toBeVisible();
  expect(
    await apiJson<{ status: string; paymentStatus: string | null }>(
      page.request,
      'GET',
      `/biz/physical-menu/${orderId}`,
    ),
  ).toMatchObject({
    status: 'paid',
    paymentStatus: 'paid',
  });

  // ── Admin: in production → shipped ──────────────────────────────────────────────────────────
  const adminContext = await browser.newContext({ locale: 'fr-FR', timezoneId: 'Africa/Tunis' });
  try {
    await signIn(adminContext, ACCOUNTS.admin);
    const admin = await adminContext.newPage();
    await admin.goto(`/admin/physical-orders/${orderId}`);
    // Paid by Konnect, the order waits in the fulfilment queue.
    await expect(admin.getByRole('link', { name: "PDF d'impression" })).toBeVisible();
    for (const status of ['in_production', 'shipped'] as const) {
      const nextStatus = admin.getByLabel('Passer à');
      await expect(nextStatus.locator(`option[value="${status}"]`)).toBeAttached();
      await nextStatus.selectOption(status);
      if (status === 'shipped')
        await admin.getByLabel('Note de suivi').fill('Colis Aramex TN-123456');
      const saved = admin.waitForResponse(
        (r) =>
          r.url().includes(`/admin/physical-orders/${orderId}`) && r.request().method() !== 'GET',
      );
      await admin.getByRole('button', { name: 'Enregistrer' }).click();
      expect((await saved).ok()).toBe(true);
      await expect(nextStatus).toHaveValue('');
      const current = await apiJson<{ status: string }>(
        adminContext.request,
        'GET',
        `/admin/physical-orders/${orderId}`,
      );
      expect(current.status).toBe(status);
    }
  } finally {
    await adminContext.close();
  }

  // The owner sees it shipped and in sync.
  await page.goto(`/dashboard/physical-menu/${orderId}`);
  await expect(page.getByText('Colis Aramex TN-123456')).toBeVisible();
  await expect(
    page.getByText(/Les \d+ prix de ce menu correspondent à votre menu digital/),
  ).toBeVisible();

  // ── Price change in the menu editor ─────────────────────────────────────────────────────────
  await changePrice(page, ITEM.name, ITEM.oldPrice, ITEM.newPrice);

  await page.goto('/dashboard/physical-menu');
  await expect(page.getByText('Désynchronisé (1 prix)').first()).toBeVisible();
  await page.goto(`/dashboard/physical-menu/${orderId}`);
  await expect(page.getByText(/^1 prix a changé depuis l.impression\.$/)).toBeVisible();

  // ── Swap Guide: _4,700 → _5,000 = position 2 "4"→"5", position 4 "7"→"0" ──────────────────────
  await clickLinkTo(
    page,
    page.getByRole('link', { name: 'Ouvrir le Guide d’échange' }),
    `/dashboard/physical-menu/${orderId}/swap-guide`,
  );
  await expect(page.getByText('1 emplacement à mettre à jour')).toBeVisible();
  await expect(page.getByText(ITEM.name, { exact: true })).toBeVisible();
  await expect(page.getByText(`${ITEM.oldPrice} DT → ${ITEM.newPrice} DT`)).toBeVisible();
  // Tiles as printed (leading blank: the slot has 2 dinar digits) and as they must become.
  await expect(page.getByLabel('Sur le panneau:  4,700')).toBeVisible();
  await expect(page.getByLabel('Nouveau prix:  5,000')).toBeVisible();
  const swaps = page.getByRole('listitem').filter({ hasText: /Position \d+ :/ });
  await expect(swaps).toHaveCount(2);
  await expect(swaps).toContainText([
    'Position 2 : retirez « 4 » → placez « 5 »',
    'Position 4 : retirez « 7 » → placez « 0 »',
  ]);
  await expectPdf(
    page.request,
    (await page
      .getByRole('link', { name: 'Imprimer le Guide d’échange (PDF)' })
      .getAttribute('href')) ?? '',
  );

  // ── "I updated the physical menu" → back in sync ────────────────────────────────────────────
  await page.getByRole('button', { name: 'J’ai mis à jour le menu physique' }).click();
  const confirm = page.getByRole('dialog', { name: 'Avez-vous échangé les chiffres ?' });
  await confirm.getByRole('button', { name: /^Oui, c.est fait$/ }).click();
  await expect(confirm).toBeHidden();
  await expect(page.getByText('Votre menu physique est à jour', { exact: true })).toBeVisible();

  await page.goto(`/dashboard/physical-menu/${orderId}`);
  await expect(
    page.getByText(/Les \d+ prix de ce menu correspondent à votre menu digital/),
  ).toBeVisible();
});

/**
 * Follows a client-side link. A click landing while the page still hydrates is occasionally
 * dropped by the App Router, so the click is retried until the URL changes.
 */
async function clickLinkTo(page: Page, link: Locator, path: string): Promise<void> {
  await expect(link).toHaveAttribute('href', path);
  await expect(async () => {
    if (!page.url().endsWith(path)) await link.click();
    await expect(page).toHaveURL(new RegExp(`${path}$`), { timeout: 3_000 });
  }).toPass({ timeout: 20_000 });
}

/** Edits an item price inline in the menu editor (commit on blur) and waits for the save. */
async function changePrice(page: Page, itemName: string, from: string, to: string): Promise<void> {
  await page.goto('/dashboard/menu');
  const input = page.getByLabel(`Prix de ${itemName}`, { exact: true });
  await expect(input).toHaveValue(from);
  const saved = page.waitForResponse(
    (r) =>
      /\/api\/v1\/biz\/.*items/.test(r.url()) &&
      ['PATCH', 'PUT', 'POST'].includes(r.request().method()),
  );
  await input.fill(to);
  await input.blur();
  expect((await saved).ok()).toBe(true);
  await expect(input).toHaveValue(to);
}
