import { expect, test } from '@playwright/test';
import {
  ACCOUNTS,
  API,
  DEMO_VENUE,
  apiJson,
  baseUrl,
  mockNow,
  nowHeader,
  openInstant,
  originHeaders,
  selectVenue,
  signIn,
} from './support/flow';
import { samplePng } from './support/owner';

const DAY = 86_400_000;

/** Spec §8.3 step 8: physical menu status changes reach the owner inside the dashboard. */
test('the dashboard bell shows a physical menu status change and opens the order', async ({ browser, page }) => {
  const orderId = 'seed_physical_order_2'; // in production in the seed
  await signIn(page, ACCOUNTS.owner1);
  await selectVenue(page.context(), DEMO_VENUE.id);
  await apiJson(page.request, 'POST', '/notifications/read', { data: {} });

  const admin = await browser.newContext({ baseURL: baseUrl() });
  try {
    await signIn(admin, ACCOUNTS.admin);
    await apiJson(admin.request, 'PATCH', `/admin/physical-orders/${orderId}`, { data: { status: 'shipped' } });
  } finally {
    await admin.close();
  }

  await page.goto('/dashboard');
  await expect(page.getByTestId('notification-count')).toHaveText('1');
  await page.getByTestId('notification-bell').click();
  const latest = page.getByTestId('notification-item').first();
  await expect(latest).toContainText('Votre menu physique');
  await latest.click();
  await expect(page).toHaveURL(new RegExp(`/dashboard/physical-menu/${orderId}$`));
  await expect(page.getByTestId('notification-count')).toBeHidden();
});

/** Spec §6.9: an approved `search_inline` banner is shown, labelled, in the results of its area. */
test('a search_inline banner shows as Sponsorisé in the explore results of its area', async ({ browser, page }) => {
  await signIn(page, ACCOUNTS.owner1);
  const now = Date.now();
  // Banner images are real uploads of the submitter (free URLs are refused).
  const upload = await page.request.post(`${API}/uploads`, {
    headers: originHeaders(),
    multipart: { kind: 'banner', file: { name: 'banner.png', mimeType: 'image/png', buffer: await samplePng() } },
  });
  expect(upload.status()).toBe(201);
  const { thumb, card, full } = (await upload.json()) as { thumb: string; card: string; full: string };
  const banner = await apiJson<{ id: string }>(page.request, 'POST', '/biz/banners', {
    data: {
      venueId: DEMO_VENUE.id,
      image: { thumb, card, full },
      targetVenueId: DEMO_VENUE.id,
      placement: 'search_inline',
      scope: { kind: 'governorate', governorate: 'tunis' },
      startsAt: new Date(now - DAY / 2).toISOString(),
      endsAt: new Date(now + 5 * DAY).toISOString(),
    },
  });
  await page.goto('/explore?governorate=tunis');
  await expect(page.locator('[data-venue-id]').first()).toBeVisible();
  await expect(page.getByTestId('sponsored-banner')).toHaveCount(0); // not approved yet

  const admin = await browser.newContext({ baseURL: baseUrl() });
  try {
    await signIn(admin, ACCOUNTS.admin);
    await apiJson(admin.request, 'POST', `/admin/banners/${banner.id}/review`, {
      data: { decision: 'approve', priceMillimes: 0 },
    });
  } finally {
    await admin.close();
  }

  await page.reload();
  const inline = page.getByTestId('sponsored-banner');
  await expect(inline).toContainText('Sponsorisé');
  await expect(inline).toHaveAttribute('href', `/v/${DEMO_VENUE.slug}`);
  await page.goto('/explore?governorate=sousse');
  await expect(page.locator('[data-venue-id]').first()).toBeVisible();
  await expect(page.getByTestId('sponsored-banner')).toHaveCount(0);
});

/** Spec §6.8: the "QR scans" KPI counts visits, not page renders. */
test('refreshing the QR menu or switching its language is not a new scan', async ({ browser, page }) => {
  await signIn(page, ACCOUNTS.owner1);
  const scans = async () =>
    (await apiJson<{ kpis: { qrScans: number } }>(page.request, 'GET', `/biz/analytics?venueId=${DEMO_VENUE.id}&days=7`)).kpis.qrScans;
  const before = await scans();

  const guest = await browser.newContext({ baseURL: baseUrl(), locale: 'fr-FR' });
  try {
    const menu = await guest.newPage();
    for (let visit = 0; visit < 3; visit += 1) {
      await menu.goto(`/q/${DEMO_VENUE.tableT1.token}`);
      await expect(menu.getByTestId('table-banner')).toBeVisible();
    }
  } finally {
    await guest.close();
  }
  await expect.poll(scans).toBe(before + 1);
  await page.waitForTimeout(1000);
  expect(await scans()).toBe(before + 1);
});

/** Orders nobody answers keep calling for attention on the board. */
test('an order left pending for over a minute is flagged on the board until it is accepted', async ({ page, request }) => {
  const at = await openInstant(request, DEMO_VENUE.slug);
  const order = await apiJson<{ id: string }>(request, 'POST', '/orders', {
    headers: nowHeader(at),
    data: {
      venueId: DEMO_VENUE.id,
      qrToken: DEMO_VENUE.tableT1.token,
      type: 'dine_in',
      paymentMethod: 'cash',
      guestName: 'Amira',
      guestPhone: '+216 22 123 456',
      items: [{ itemId: 'seed_item_01_express', qty: 2 }], // above the venue's minimum order
    },
  });
  await signIn(page, ACCOUNTS.owner1);
  await selectVenue(page.context(), DEMO_VENUE.id);
  await mockNow(page.context(), new Date(at.getTime() + 2 * 60_000));
  await page.goto('/dashboard/orders');
  const pending = page.getByTestId('column-pending');
  await expect(pending.locator(`[data-order-id="${order.id}"]`)).toBeVisible();
  await expect(pending.locator('[data-overdue]')).toBeVisible();
  await expect(page).toHaveTitle(/^\(\d+\)/);

  // Answer everything that waits: the flag goes away.
  for (let left = await pending.getByTestId('order-card').count(); left > 0; left -= 1) {
    await pending.getByTestId('order-card').first().getByTestId('order-action-accepted').click();
    await expect(pending.getByTestId('order-card')).toHaveCount(left - 1);
  }
  await expect(pending.locator('[data-overdue]')).toHaveCount(0);
});
