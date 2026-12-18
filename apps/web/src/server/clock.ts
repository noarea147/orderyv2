/**
 * Mockable clock. ALL time-dependent server logic (open status, boosts, events, Ramadan, order
 * timestamps, analytics periods…) must call `now()` instead of `new Date()` / `Date.now()`.
 *
 * Resolution order:
 *   1. the request override: header `x-ordery-now` (alias `x-test-now`) or cookie `ordery_now`,
 *      an ISO date-time — set automatically inside `route()`; in server components use
 *      `await serverNow()`;
 *   2. the `TEST_NOW` environment variable (ISO date-time; the whole process is frozen there);
 *   3. the real clock.
 *
 * Overrides are honoured only when `env.timeMockAllowed` (never in production unless `E2E=1`).
 */
import { currentRequest } from './context';
import { env } from './env';

export const NOW_HEADER = 'x-ordery-now';
export const NOW_HEADER_ALIAS = 'x-test-now';
export const NOW_COOKIE = 'ordery_now';

function parseInstant(value: string | null | undefined): Date | undefined {
  if (!value) return undefined;
  const trimmed = decodeURIComponent(value).trim();
  const date = /^\d{10,}$/.test(trimmed) ? new Date(Number(trimmed)) : new Date(trimmed);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function cookieValue(cookieHeader: string | null, name: string): string | undefined {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(';')) {
    const index = part.indexOf('=');
    if (index > 0 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return undefined;
}

/** Reads the mocked instant of a request (undefined when absent or not allowed). */
export function nowOverrideFromHeaders(headers: Headers): Date | undefined {
  if (!env.timeMockAllowed) return undefined;
  return (
    parseInstant(headers.get(NOW_HEADER)) ??
    parseInstant(headers.get(NOW_HEADER_ALIAS)) ??
    parseInstant(cookieValue(headers.get('cookie'), NOW_COOKIE))
  );
}

/** Current instant (fresh `Date` each call, safe to mutate). */
export function now(): Date {
  const override = currentRequest()?.nowOverride;
  if (override) return new Date(override.getTime());
  if (env.timeMockAllowed) {
    const frozen = parseInstant(process.env.TEST_NOW);
    if (frozen) return frozen;
  }
  return new Date();
}

/** `now()` for a request you hold but that did not go through `route()` (webhooks, middleware). */
export function nowFor(headers: Headers): Date {
  return nowOverrideFromHeaders(headers) ?? now();
}

/** `now()` for server components / server actions (reads the incoming request headers). */
export async function serverNow(): Promise<Date> {
  const { headers } = await import('next/headers');
  return nowFor(await headers());
}
