import { expect, test, type Locator, type Page } from '@playwright/test';
import { ACCOUNTS, DEMO_VENUE, mockNow, openInstant, selectVenue, signIn } from './support/flow';

/**
 * Spec §15 — E2E 2: a guest scans the table QR, orders 2 items with options and pays cash; the
 * order shows up live on the staff board, staff move it to Ready and the guest page follows live.
 */
test('guest orders from a table QR and follows the order live while staff move it to Ready', async ({
  browser,
  page,
  request,
}) => {
  await page.context().route('**/_next/image?**', (route) => route.abort());
  const table = DEMO_VENUE.tableT1;
  // The venue must be open to take orders: pin the server clock to 11:00 Tunis on an open day.
  const at = await openInstant(request, DEMO_VENUE.slug);
  await mockNow(page.context(), at);

  // ── Guest: table QR menu ────────────────────────────────────────────────────────────────────
  await page.goto(`/q/${table.token}`);
  await expect(page.getByTestId('table-banner')).toHaveText(
    `Vous êtes à la ${table.label} — ${table.zone}`,
  );

  // The main menu ("Carte") holds both items; the breakfast menu may be the one shown at 11:00.
  const carteTab = page.getByRole('tab', { name: /^Carte/ });
  if (await carteTab.isVisible()) await carteTab.click();

  // Cappuccino (first size) with oat milk: 5,400 + 1,000.
  await openItem(page, 'Cappuccino');
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('radio', { name: "Lait d'avoine" }).check();
  await expect(sheet.getByTestId('add-to-cart')).toContainText('6,400');
  await sheet.getByTestId('add-to-cart').click();
  await expect(sheet).toBeHidden();

  // Crêpe chocolat-noisette with banana and strawberries: 7,500 + 1,000 + 1,500.
  await openItem(page, 'Crêpe chocolat-noisette');
  await sheet.getByRole('checkbox', { name: 'Banane' }).check();
  await sheet.getByRole('checkbox', { name: 'Fraises' }).check();
  await expect(sheet.getByTestId('add-to-cart')).toContainText('10,000');
  await sheet.getByTestId('add-to-cart').click();
  await expect(sheet).toBeHidden();

  // ── Guest: checkout (dine-in at T1, cash) ───────────────────────────
  await page.getByTestId('view-cart').click();
  const cart = page.getByRole('dialog');
  await expect(cart.getByRole('heading', { name: 'Votre commande' })).toBeVisible();
  const lines = cart.getByRole('list', { name: 'Votre commande' }).getByRole('listitem');
  await expect(lines).toHaveCount(2);
  await expect(lines.filter({ hasText: 'Cappuccino' })).toContainText("Lait d'avoine");
  await expect(lines.filter({ hasText: 'Crêpe chocolat-noisette' })).toContainText('Banane');
  const dineIn = cart.getByRole('button', { name: `Table ${table.label}` });
  const name = cart.getByLabel('Votre nom');
  const phone = cart.getByLabel('Votre téléphone');
  await expect(name).toHaveCount(0);
  await expect(phone).toHaveCount(0);
  await cart.getByRole('button', { name: 'À emporter' }).click();
  await name.fill('Yasmine');
  await phone.fill('123');
  await dineIn.click();
  await expect(name).toHaveCount(0);
  await expect(phone).toHaveCount(0);
  await cart.getByRole('radio', { name: 'Espèces au comptoir' }).check();
  await expect(cart.getByTestId('place-order')).toContainText('16,400');
  // The tracking page follows the order over Server-Sent Events.
  const guestStream = page.waitForRequest((r) => /\/api\/v1\/orders\/[^/]+\/stream/.test(r.url()));
  const submitted = page.waitForRequest(r => r.method() === 'POST' && r.url().endsWith('/api/v1/orders'));
  await cart.getByTestId('place-order').click();
  const payload = (await submitted).postDataJSON();
  expect(payload).not.toHaveProperty('guestName');
  expect(payload).not.toHaveProperty('guestPhone');

  await expect(page).toHaveURL(new RegExp(`/q/${table.token}/order/[^/?]+\\?t=`));
  const orderId = new URL(page.url()).pathname.split('/').pop() ?? '';
  const guestStatus = page.getByTestId('order-status');
  await expect(guestStatus.locator('[data-status]')).toHaveAttribute('data-status', 'pending');
  await expect(page.getByTestId('order-total')).toContainText('16,400');
  await guestStream;

  // ── Staff (venue manager) in a second browser: the live order board ────────────────────────
  const staff = await browser.newContext({ locale: 'fr-FR', timezoneId: 'Africa/Tunis' });
  try {
    await staff.route('**/_next/image?**', (route) => route.abort());
    await signIn(staff, ACCOUNTS.manager);
    await selectVenue(staff, DEMO_VENUE.id);
    await mockNow(staff, at);
    const board = await staff.newPage();
    await board.goto('/dashboard/orders');
    await expect(board.getByText('En direct')).toBeVisible();

    const card = board.locator(`[data-testid="order-card"][data-order-id="${orderId}"]`);
    await expect(board.getByTestId('column-pending').locator(card)).toBeVisible();
    await expect(card).toContainText(`Table ${table.label}`);
    await expect(card).toContainText('Cappuccino');
    await expect(card).toContainText("Lait d'avoine");
    await expect(card).toContainText('Crêpe chocolat-noisette');

    // Accepted → Preparing → Ready; the guest page (no reload) follows each step.
    for (const [status, column] of [
      ['accepted', 'column-accepted'],
      ['preparing', 'column-preparing'],
      ['ready', 'column-ready'],
    ] as const) {
      await card.getByTestId(`order-action-${status}`).click();
      await expect(board.getByTestId(column).locator(card)).toBeVisible();
      await expect(card).toHaveAttribute('data-status', status);
      await expect(guestStatus.locator('[data-status]')).toHaveAttribute('data-status', status);
    }
    await expect(guestStatus).toContainText('Prête');
  } finally {
    await staff.close();
  }
});

/** Opens the item sheet of a menu item (cards are labelled "<name>, <price>"). */
async function openItem(page: Page, name: string): Promise<Locator> {
  const item = page.getByTestId('menu-item').filter({ hasText: name }).first();
  await item.click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('heading', { name })).toBeVisible();
  return sheet;
}
