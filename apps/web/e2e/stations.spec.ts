import { expect, test, type Page } from '@playwright/test';
import {
  ACCOUNTS,
  DEMO_VENUE,
  mockNow,
  openInstant,
  selectVenue,
  signIn,
  baseUrl,
} from './support/flow';

test('signed-out visitors are sent to login with the station preserved', async ({ request }) => {
  for (const mode of ['waiter', 'pos', 'prep']) {
    const path = '/dashboard/orders?station=' + mode;
    const res = await request.get(path, { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    const login = new URL(res.headers().location!, baseUrl());
    expect(login.pathname).toBe('/login');
    expect(login.searchParams.get('next')).toBe(path);
  }
});
type Mode = 'pos' | 'prep' | 'waiter';
const button = (p: Page, name: string | RegExp) =>
  p.getByRole('button', { name, exact: typeof name === 'string' });
const cart = (p: Page) => p.getByTestId('staff-cart');
const card = (p: Page, note: string) => p.getByTestId('order-card').filter({ hasText: note });
const ticket = (p: Page, note: string) => card(p, note).locator('..');
const send = (p: Page) => button(p, /^Send order/);
async function open(p: Page, mode: Mode, lang = 'en') {
  await p.context().addCookies([{ name: 'ordery_locale', value: lang, url: baseUrl() }]);
  await p.setViewportSize(
    mode === 'waiter' ? { width: 390, height: 844 } : { width: 1366, height: 880 },
  );
  await p.goto('/dashboard/orders?station=' + mode, { waitUntil: 'domcontentloaded' });
  await expect(p.getByTestId('station-' + mode)).toBeVisible();
}
async function add(p: Page, note: string, item?: RegExp) {
  await cart(p)
    .getByRole('button', { name: item ?? /Cappuccino/ })
    .first()
    .click();
  const sheet = p.getByRole('dialog');
  if (!item) await sheet.getByRole('radio', { name: /oat/i }).check();
  await sheet.locator('textarea').fill(note);
  await sheet.getByTestId('add-to-cart').click();
  await expect(sheet).toBeHidden();
  await expect(cart(p)).toContainText(note);
}
async function submit(p: Page) {
  const response = p.waitForResponse(
    (r) =>
      r.request().method() === 'POST' && r.url().endsWith('/venues/' + DEMO_VENUE.id + '/orders'),
  );
  await send(p).click();
  const r = await response;
  expect(r.ok(), await r.text()).toBeTruthy();
  await expect(cart(p)).toBeHidden();
  return r.request().postDataJSON().items as { itemId: string }[];
}
test.describe('Service stations', () => {
  test.beforeEach(async ({ context, request }) => {
    // Seeded photos use an external CDN. These tests exercise ordering, not image delivery.
    await context.route('**/_next/image?**', (route) => route.abort());
    await signIn(context, ACCOUNTS.owner1);
    await selectVenue(context, DEMO_VENUE.id);
    await mockNow(context, await openInstant(request, DEMO_VENUE.slug));
  });
  test('table order, move, prepare, serve, collect and print', async ({
    page: w,
    context,
  }, info) => {
    const note = 'Extra foam ' + Date.now();
    const p = await context.newPage(),
      b = await context.newPage();
    await open(w, 'waiter');
    await open(p, 'pos');
    await open(b, 'prep');
    await w.getByLabel('Area', { exact: true }).selectOption({ label: 'Terrasse' });
    await button(w, /^T1\s/).first().click();
    await button(w, /^New order/).click();
    await expect(send(w)).toBeDisabled();
    await add(w, note);
    await expect(send(w)).toContainText(/6[.,]400/);
    await submit(w);
    await expect(card(b, note)).toContainText(/oat/i);
    await expect(card(b, note)).not.toContainText(/6[.,]400/);
    await expect(card(p, note)).toContainText('T1');
    await ticket(w, note).getByText('Move ticket').click();
    await w.getByRole('dialog').getByRole('button', { name: 'T2', exact: true }).click();
    await expect(card(w, note)).toContainText('T2');
    await expect(card(p, note)).toContainText('T2');
    await expect(card(b, note)).toContainText('T2');
    await expect(button(w, /New order.*T2/)).toBeVisible();
    for (const state of ['accepted', 'preparing', 'ready']) {
      await card(b, note)
        .getByTestId('order-action-' + state)
        .click();
    }
    await expect(card(b, note)).toHaveCount(0);
    await card(w, note).getByTestId('order-action-served').click();
    await expect(ticket(p, note)).toContainText(/served/i);
    await ticket(p, note).getByText('Collect cash').click();
    const pay = button(p, /Mark paid/);
    for (const value of ['', 'bad', '-1', '1', '6.399']) {
      await p.locator('#received').fill(value);
      await expect(pay).toBeDisabled();
    }
    await expect(p.getByRole('dialog')).toContainText(/Still due.*0[.,]001/);
    await p.locator('#shares').selectOption('3');
    await expect(p.getByRole('dialog')).toContainText(/2[.,]134.*2[.,]133|2[.,]133.*2[.,]134/);
    await button(p, 'Exact amount').click();
    await expect(pay).toBeEnabled();
    await p.locator('#received').fill('10,000');
    await expect(p.getByRole('dialog')).toContainText(/Change.*3[.,]600/);
    await p.emulateMedia({ media: 'print' });
    await expect(p.locator('#counter-receipt')).toContainText('Cappuccino');
    await expect(pay).toBeHidden();
    const pdf = await p.pdf({ format: 'A5', path: info.outputPath('receipt.pdf') });
    expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)).toHaveLength(1);
    await p.emulateMedia({ media: 'screen' });
    // Reproduce a live payment update arriving before the POST response.
    let release!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    await p.route('**/mark-paid', async (route) => {
      const response = await route.fetch({ timeout: test.info().timeout });
      await hold;
      await route.fulfill({ response });
    });
    try {
      await pay.click();
      await expect(pay).toBeHidden();
      await expect(card(w, note)).toHaveCount(0);
      await p.keyboard.press('Escape');
      await expect(p.getByRole('dialog')).toBeHidden();
    } finally {
      release();
    }
    await button(p, 'Paid').click();
    await expect(ticket(p, note)).toContainText('Review ticket');
  });

  test('pickup validation, editing, lost response retry, mixed prep and rejection', async ({
    page: p,
    context,
  }) => {
    await open(p, 'pos');
    const b = await context.newPage();
    await open(b, 'prep');
    const note = 'Light ice ' + Date.now();
    const name = 'Guest ' + Date.now();
    await button(p, 'Counter pickup').click();
    const search = p.getByLabel('Search the menu');
    await search.fill('xyznonexistent');
    await expect(cart(p).getByText('Cappuccino')).toHaveCount(0);
    await search.fill('capp');
    await add(p, note);
    await button(p, 'Remove').click();
    await expect(cart(p)).not.toContainText(note);
    await add(p, note);
    await search.fill('');
    await add(p, 'No sugar', /Tunisian lemonade/);
    await p.getByLabel('Pickup name').fill('X');
    await expect(send(p)).toBeDisabled();
    await p.getByLabel('Pickup name').fill(name);
    p.once('dialog', (d) => d.dismiss());
    await cart(p).getByText('Cancel', { exact: true }).click();
    await expect(cart(p)).toContainText(note);
    const endpoint = '**/biz/venues/' + DEMO_VENUE.id + '/orders';
    let lost = false;
    await p.route(endpoint, async (route) => {
      if (route.request().method() !== 'POST' || lost) return route.continue();
      const response = await route.fetch({ timeout: test.info().timeout });
      lost = response.ok();
      await route.abort('failed');
    });
    await send(p).click();
    await expect.poll(() => lost).toBe(true);
    await expect(send(p)).toBeEnabled();
    await submit(p);
    await p.getByLabel('Table, name or ticket').fill(name);
    await expect(p.getByTestId('order-card')).toHaveCount(1);
    await expect(card(b, note)).toBeVisible();
    await expect(card(b, note)).not.toContainText(name);
    await b.locator('summary').filter({ hasText: 'Preparation sections' }).click();
    await button(b, 'Cold drinks').click();
    await b.reload({ waitUntil: 'domcontentloaded' });
    await expect(ticket(b, note)).toContainText('Mixed ticket');
    await expect(card(b, note)).toContainText('Tunisian lemonade');
    await expect(card(b, note)).toContainText('Cappuccino');
    await card(p, note)
      .getByRole('button', { name: /More actions/ })
      .click();
    await p.getByRole('menuitem', { name: /Reject/ }).click();
    await expect(p.getByTestId('confirm-reject')).toBeDisabled();
    await p.locator('#reject-reason').fill('Test order');
    await p.getByTestId('confirm-reject').click();
    await expect(card(p, note)).toHaveCount(0);
    await expect(card(b, note)).toHaveCount(0);
  });
  for (const mode of ['waiter', 'pos', 'prep'] as const) {
    test(mode + ' fullscreen, French and Arabic layout', async ({ page }, info) => {
      for (const lang of ['en', 'fr', 'ar']) {
        await open(page, mode, lang);
        await expect(page.locator('html')).toHaveAttribute('lang', lang);
        if (lang === 'ar') await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
        if (mode === 'prep') await expect(page.getByTestId('order-card').first()).toBeVisible();
        else await expect(page.getByRole('combobox').last().locator('option')).not.toHaveCount(1);
        if (lang === 'en') {
          const toggle = button(page, 'Full screen');
          for (const enabled of [true, false]) {
            await toggle.click();
            await expect
              .poll(() => page.evaluate(() => !!document.fullscreenElement))
              .toBe(enabled);
          }
        }
        await info.attach(mode + '-' + lang, {
          body: await page.screenshot(),
          contentType: 'image/png',
        });
        for (const width of mode === 'waiter' ? [390, 320] : [1366, 1024, 768]) {
          await page.setViewportSize({ width, height: 850 });
          expect
            .soft(
              await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
              lang + ' ' + width,
            )
            .toBeLessThanOrEqual(1);
        }
      }
    });
  }

  test('table calls and bill requests reach staff and can be acknowledged', async ({
    page: w,
    context,
    browser,
    request,
  }) => {
    await open(w, 'waiter');
    const p = await context.newPage();
    await open(p, 'pos');
    const guest = await browser.newPage({ baseURL: baseUrl(), locale: 'en-US' });
    try {
      await guest.context().route('**/_next/image?**', (route) => route.abort());
      await mockNow(guest.context(), await openInstant(request, DEMO_VENUE.slug));
      await guest.goto('/q/' + DEMO_VENUE.tableT1.token);
      await expect(async () => {
        await guest.getByTestId('request-bill').click({ timeout: 2000 });
        await expect(guest.getByRole('dialog')).toBeVisible({ timeout: 1500 });
      }).toPass({ timeout: 30000 });
      await guest.keyboard.press('Escape');
      for (const [id, text, staff] of [
        ['call-waiter', 'T1 calls the waiter', w],
        ['request-bill', 'T1 asks for the bill', p],
      ] as const) {
        const sent = guest.waitForResponse(
          (r) => r.request().method() === 'POST' && r.url().endsWith('/service-requests'),
        );
        await guest.getByTestId(id).click();
        if (id === 'request-bill')
          await guest.getByRole('dialog').getByRole('button').first().click();
        const ack = (s: Page) =>
          s
            .getByTestId('service-request')
            .filter({ hasText: text })
            .getByRole('button', { name: 'On my way' });
        const res = await sent;
        expect(res.ok(), await res.text()).toBeTruthy();
        await expect(ack(w)).toBeVisible();
        await expect(ack(p)).toBeVisible();
        await ack(staff).click();
        await expect(ack(w)).toHaveCount(0);
        await expect(ack(p)).toHaveCount(0);
      }
    } finally {
      await guest.close();
    }
  });

  test('POS table entry, offline cart recovery, acceptance and cancellation', async ({
    page,
    context,
  }) => {
    await open(page, 'pos');
    const note = 'Take away cup ' + Date.now();
    await page.getByLabel('Choose a table').selectOption({ label: 'T2 · Terrasse' });
    await button(page, /^New order/).click();
    await add(page, note);
    await context.setOffline(true);
    try {
      const failed = page.waitForEvent(
        'requestfailed',
        (r) => r.method() === 'POST' && r.url().endsWith('/orders'),
      );
      await send(page).click();
      await failed;
      await expect(send(page)).toBeEnabled();
      await expect(cart(page)).toContainText(note);
    } finally {
      await context.setOffline(false);
    }
    await submit(page);
    await expect(card(page, note)).toHaveCount(1);
    await card(page, note).getByTestId('order-action-accepted').click();
    await expect(card(page, note)).toHaveAttribute('data-status', 'accepted');
    await card(page, note)
      .getByRole('button', { name: /More actions/ })
      .click();
    await page.getByRole('menuitem', { name: 'Cancel order' }).click();
    await page.locator('#reject-reason').fill('Customer left');
    await page.getByTestId('confirm-reject').click();
    await expect(card(page, note)).toHaveCount(0);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('station-pos')).toBeVisible();
    await expect(card(page, note)).toHaveCount(0);
  });

  test('prep marks a drink unavailable, POS recalculates the balance and can cancel', async ({
    page: p,
    context,
  }) => {
    const b = await context.newPage();
    await open(p, 'pos');
    await open(b, 'prep');
    await button(p, 'Counter pickup').click();
    const note = 'Stock check ' + Date.now();
    await add(p, note);
    await add(p, 'No ice', /Tunisian lemonade/);
    await p.getByLabel('Pickup name').fill('Stock check');
    const items = await submit(p);
    const unavailable = card(b, note).getByRole('button', { name: /Tunisian lemonade/ });
    await unavailable.click();
    await button(b, 'Back').click();
    await expect(unavailable).toBeVisible();
    await unavailable.click();
    try {
      const update = b.waitForResponse(
        (r) => r.request().method() === 'POST' && r.url().endsWith('/unavailable'),
      );
      await button(b, 'Confirm').click();
      const result = await update;
      expect(result.ok(), await result.text()).toBeTruthy();
      await expect(card(p, note)).toContainText('Unavailable');
      await expect(card(p, note)).toContainText(/6[.,]400/);
      await ticket(p, note).getByText('Collect cash').click();
      const receipt = p.locator('#counter-receipt');
      await expect(receipt).toBeVisible();
      await expect(receipt).toContainText('Cappuccino');
      await expect(receipt).not.toContainText('Tunisian lemonade');
      await p.getByRole('dialog').filter({ has: receipt }).press('Escape');
      await expect(receipt).toBeHidden();
    } finally {
      const restored = await p.request.post(
        '/api/v1/biz/venues/' + DEMO_VENUE.id + '/availability',
        { headers: { origin: baseUrl() }, data: { itemIds: [items[1]!.itemId], available: true } },
      );
      expect(restored.ok(), await restored.text()).toBeTruthy();
    }
    await card(p, note).getByTestId('order-action-accepted').click();
    await expect(card(p, note)).toHaveAttribute('data-status', 'accepted');
    await card(p, note)
      .getByRole('button', { name: /More actions/ })
      .click();
    await p.getByRole('menuitem', { name: 'Cancel order' }).click();
    await p.getByTestId('confirm-reject').click();
    await expect(card(b, note)).toHaveCount(0);
  });
});
