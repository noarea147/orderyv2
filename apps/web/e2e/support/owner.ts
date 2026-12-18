import { expect, type APIRequestContext, type Page } from '@playwright/test';
import sharp from 'sharp';

/** Seeded accounts used by the owner specs (see docs/contracts/db.md). */
export const OWNER_FREE = { email: 'owner3@ordery.local', password: 'Owner1234!' } as const;
export const OWNER_PREMIUM = { email: 'owner1@ordery.local', password: 'Owner1234!' } as const;
/** The free-plan venue of owner3 (its only venue) and its table T1 QR token. */
export const FREE_VENUE = { id: 'seed_venue_26', slug: 'cafe-el-fell', tableT1Token: 'seedfree000000000000T1' } as const;
/** The demo venue (owner1, premium) and its table T1. */
export const MAIN_VENUE = { id: 'seed_venue_01', slug: 'cafe-jasmin-du-lac', tableT1Token: 'seedtable00000000000T1' } as const;

export const API = '/api/v1';

/** Unique, readable suffix so every run creates fresh accounts / venues (no clean-up needed). */
export function uniqueSuffix(): string {
  return `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;
}

/** Base URL of the server under test (set by playwright.config.ts). */
export function baseUrl(): string {
  return process.env.E2E_BASE_URL ?? 'http://localhost:3000';
}

/** Headers for cookie-authenticated unsafe requests (Better Auth + our CSRF check want an Origin). */
function originHeaders(): Record<string, string> {
  return { origin: baseUrl() };
}

/** Signs a user in through the auth API; the session cookie lands in the page's browser context. */
export async function signInViaApi(page: Page, email: string, password: string): Promise<void> {
  const response = await page.request.post(`${API}/auth/sign-in/email`, {
    data: { email, password },
    headers: originHeaders(),
  });
  expect(response.status(), await response.text()).toBe(200);
}

/** Creates a customer account through the auth API (signed in afterwards). */
export async function signUpViaApi(page: Page, user: { name: string; email: string; password: string }): Promise<void> {
  const response = await page.request.post(`${API}/auth/sign-up/email`, {
    data: { ...user, locale: 'fr' },
    headers: originHeaders(),
  });
  expect(response.status(), await response.text()).toBe(200);
}

/** JSON call to our REST API with the context's cookies; asserts the status and returns the body. */
export async function apiCall<T = unknown>(
  request: APIRequestContext,
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
  expectedStatus?: number,
): Promise<{ status: number; body: T }> {
  const response = await request.fetch(`${API}${path}`, {
    method,
    headers: originHeaders(),
    ...(body === undefined ? {} : { data: body }),
  });
  const text = await response.text();
  if (expectedStatus !== undefined) expect(response.status(), `${method} ${path}: ${text}`).toBe(expectedStatus);
  return { status: response.status(), body: (text ? JSON.parse(text) : null) as T };
}

/** A real (decodable) PNG for upload fields; the server resizes it to WebP. */
export async function samplePng(width = 800, height = 450): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 3, background: { r: 196, g: 98, b: 45 } },
  })
    .png()
    .toBuffer();
}

interface VenueDto {
  id: string;
  slug: string;
}
interface MenuTreeDto {
  menus: { id: string; isDefault: boolean; sections: { id: string; items: { id: string }[] }[] }[];
  usage: { items: { count: number; limit: number | null } };
}

/**
 * Fresh owner on the free plan, set up through the API (fast): account, business, one venue,
 * one section. Leaves the browser context signed in as that owner.
 */
export async function createFreeOwnerWithVenue(page: Page): Promise<{
  email: string;
  venue: VenueDto;
  menuId: string;
  sectionId: string;
}> {
  const suffix = uniqueSuffix();
  const email = `owner.free.${suffix}@e2e.ordery.local`;
  await signUpViaApi(page, { name: `Owner ${suffix}`, email, password: 'Owner1234!' });
  await apiCall(page.request, 'POST', '/biz/businesses', {
    legalName: `SARL Limite ${suffix}`,
    displayName: `Limite ${suffix}`,
    phone: '+216 71 234 567',
    email,
  }, 201);
  const venue = await apiCall<VenueDto>(page.request, 'POST', '/biz/venues', {
    name: `Café Limite ${suffix}`,
    types: ['cafe'],
    governorate: 'tunis',
    city: 'Tunis',
    neighborhood: 'Lac 2',
    address: 'Rue du Lac Léman',
    lat: 36.8442,
    lng: 10.2681,
    phone: '+216 71 234 567',
  }, 201);
  const tree = await apiCall<MenuTreeDto>(page.request, 'GET', `/biz/venues/${venue.body.id}/menus`, undefined, 200);
  const menu = tree.body.menus.find((m) => m.isDefault) ?? tree.body.menus[0];
  if (!menu) throw new Error('a new venue should come with a default menu');
  const section = await apiCall<{ id: string }>(page.request, 'POST', `/biz/menus/${menu.id}/sections`, {
    name: { fr: 'Boissons' },
  }, 201);
  return { email, venue: venue.body, menuId: menu.id, sectionId: section.body.id };
}

/** Adds `count` priced items to a section through the API. */
export async function addItemsViaApi(request: APIRequestContext, sectionId: string, count: number, prefix = 'Article'): Promise<void> {
  for (let i = 0; i < count; i += 1) {
    await apiCall(request, 'POST', '/biz/items', {
      sectionId,
      name: { fr: `${prefix} ${i + 1}` },
      priceMillimes: 1000 + i * 100,
    }, 201);
  }
}

/** Width check used by the RTL specs: nothing may scroll sideways. */
export async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth, `document is ${scrollWidth}px wide in a ${innerWidth}px viewport`).toBeLessThanOrEqual(innerWidth);
}

/** Selects the Arabic UI (cookie read by the locale resolver of the web app). */
export async function useArabic(page: Page): Promise<void> {
  await page.context().addCookies([{ name: 'ordery_locale', value: 'ar', url: baseUrl() }]);
}
