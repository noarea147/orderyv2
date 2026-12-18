import { expect, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';

/**
 * Shared helpers of the `flow-*` specs (spec §15 end-to-end scenarios). Seed values come from
 * docs/contracts/db.md (`@ordery/db/seed-constants`); they are repeated here so the specs do not
 * pull the Prisma client into the Playwright process.
 */
export const API = '/api/v1';

export const ACCOUNTS = {
  owner1: { email: 'owner1@ordery.local', password: 'Owner1234!' },
  manager: { email: 'manager@ordery.local', password: 'Staff1234!' },
  admin: { email: 'admin@ordery.local', password: 'Admin1234!' },
} as const;

/** The demo venue (owner1, premium) and its table T1 (no seeded order uses it). */
export const DEMO_VENUE = {
  id: 'seed_venue_01',
  slug: 'cafe-jasmin-du-lac',
  tableT1: { label: 'T1', zone: 'Terrasse', token: 'seedtable00000000000T1' },
} as const;

/** Base URL of the server under test (playwright.config.ts sets it). */
export function baseUrl(): string {
  return process.env.E2E_BASE_URL ?? 'http://localhost:3000';
}

/** Cookie-session unsafe requests need an Origin (Better Auth + our CSRF check). */
export function originHeaders(): Record<string, string> {
  return { origin: baseUrl() };
}

/** Signs a seeded user in through the auth API; the session cookie lands in the context. */
export async function signIn(
  target: Page | BrowserContext,
  account: { email: string; password: string },
): Promise<void> {
  const response = await target.request.post(`${API}/auth/sign-in/email`, {
    data: { email: account.email, password: account.password },
    headers: originHeaders(),
  });
  expect(response.status(), await response.text()).toBe(200);
}

/** Selects the dashboard's current venue (cookie read by `getCurrentVenue`). */
export async function selectVenue(context: BrowserContext, venueId: string): Promise<void> {
  await context.addCookies([{ name: 'ordery_venue', value: venueId, url: baseUrl() }]);
}

/**
 * Mocks the server clock for every request of the context (cookie `ordery_now`, honoured because
 * the suite runs the server with `E2E=1`). `null` removes the mock.
 */
export async function mockNow(context: BrowserContext, instant: Date | null): Promise<void> {
  if (instant === null) {
    await context.clearCookies({ name: 'ordery_now' });
    return;
  }
  await context.addCookies([{ name: 'ordery_now', value: instant.toISOString(), url: baseUrl() }]);
}

/** `x-ordery-now` header for one API request. */
export function nowHeader(instant: Date): Record<string, string> {
  return { 'x-ordery-now': instant.toISOString() };
}

/** JSON call to the REST API; asserts the status and returns the body. */
export async function apiJson<T>(
  request: APIRequestContext,
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  path: string,
  options: { data?: unknown; headers?: Record<string, string>; status?: number } = {},
): Promise<T> {
  const response = await request.fetch(`${API}${path}`, {
    method,
    data: options.data,
    headers: { ...(method === 'GET' ? {} : originHeaders()), ...options.headers },
  });
  const text = await response.text();
  if (options.status !== undefined)
    expect(response.status(), `${method} ${path}: ${text}`).toBe(options.status);
  else expect(response.ok(), `${method} ${path} → ${response.status()}: ${text}`).toBe(true);
  return (text ? JSON.parse(text) : null) as T;
}

/**
 * First instant at 11:00 Africa/Tunis (10:00 UTC), from today on, when the venue is open — so
 * ordering does not depend on the hour the suite runs at.
 */
export async function openInstant(request: APIRequestContext, slug: string): Promise<Date> {
  const today = new Date();
  for (let day = 0; day < 8; day += 1) {
    const candidate = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + day, 10, 0, 0),
    );
    const response = await request.get(`${API}/venues/${slug}`, { headers: nowHeader(candidate) });
    expect(response.ok()).toBe(true);
    const venue = (await response.json()) as { openStatus: { isOpen: boolean } };
    if (venue.openStatus.isOpen) return candidate;
  }
  throw new Error(`${slug} is not open at 11:00 on any of the next 8 days`);
}

/** Downloads a file with the context's cookies and checks it is a PDF. */
export async function expectPdf(request: APIRequestContext, url: string): Promise<void> {
  const response = await request.get(url);
  expect(response.status(), url).toBe(200);
  const body = await response.body();
  expect(body.subarray(0, 5).toString('latin1'), url).toBe('%PDF-');
}
