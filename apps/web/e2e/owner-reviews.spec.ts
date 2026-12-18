import { expect, test } from '@playwright/test';
import { FREE_VENUE, OWNER_FREE, signInViaApi, signUpViaApi, uniqueSuffix } from './support/owner';

test.use({ actionTimeout: 20_000, navigationTimeout: 30_000 });

/**
 * Spec §15 — E2E 3: a customer writes a review (stars + text), the owner replies from
 * /dashboard/reviews, and both are visible on the public /v/<slug> page.
 */
test('a customer reviews a venue, the owner replies, both are public', async ({ browser }) => {
  test.setTimeout(120_000);
  const suffix = uniqueSuffix();
  const reviewText = `Excellent café, service rapide et terrasse agréable (${suffix}).`;
  const replyText = `Merci pour votre visite, à très bientôt ! (${suffix})`;
  const venueUrl = `/v/${FREE_VENUE.slug}?tab=reviews`;

  // ── Customer: writes the review on the public venue page.
  const customer = await browser.newContext();
  const customerPage = await customer.newPage();
  await signUpViaApi(customerPage, {
    name: `Leila ${suffix}`,
    email: `customer.${suffix}@e2e.ordery.local`,
    password: 'Customer1234!',
  });
  await customerPage.goto(venueUrl);
  await expect(customerPage.getByRole('tab', { name: /Avis/ })).toHaveAttribute('aria-selected', 'true');
  await customerPage.getByRole('button', { name: 'Donner mon avis' }).click();
  await customerPage.getByRole('radiogroup', { name: 'Votre note' }).getByRole('radio', { name: '4 étoiles' }).click();
  await customerPage.getByLabel('Racontez votre visite').fill(reviewText);
  await customerPage.getByRole('button', { name: 'Publier l’avis' }).click();
  await expect(customerPage.getByText('Merci pour votre avis !', { exact: true })).toBeVisible();
  await expect(customerPage.getByText(reviewText)).toBeVisible();
  await customer.close();

  // ── Owner: replies from the dashboard (unreplied filter).
  const owner = await browser.newContext();
  const ownerPage = await owner.newPage();
  await signInViaApi(ownerPage, OWNER_FREE.email, OWNER_FREE.password);
  await ownerPage.goto('/dashboard/reviews?replied=false');
  const card = ownerPage.getByRole('listitem').filter({ hasText: reviewText });
  await expect(card).toBeVisible();
  await expect(card.getByText('Sans réponse')).toBeVisible();
  await card.getByRole('textbox', { name: 'Rédigez une réponse publique' }).fill(replyText);
  await card.getByRole('button', { name: 'Répondre', exact: true }).click();
  await expect(ownerPage.getByText('Réponse publiée', { exact: true })).toBeVisible();
  await owner.close();

  // ── Anyone: the review and the owner's reply are on the public page.
  const guest = await browser.newContext();
  const guestPage = await guest.newPage();
  await guestPage.goto(venueUrl);
  const publicReview = guestPage.getByRole('listitem').filter({ hasText: reviewText });
  await expect(publicReview).toBeVisible();
  await expect(publicReview).toContainText('Réponse de l’établissement');
  await expect(publicReview).toContainText(replyText);
  await guest.close();
});
