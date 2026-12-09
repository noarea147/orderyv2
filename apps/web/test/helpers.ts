import { SEED_PASSWORDS } from '@tawla/db/seed-constants';
import { auth } from '@/server/auth/auth';
import type { RouteHandler } from '@/server/route';

export const ORIGIN = 'http://localhost:3000';

export const USERS = {
  admin: { email: 'admin@tawla.local', password: SEED_PASSWORDS.admin },
  owner1: { email: 'owner1@tawla.local', password: SEED_PASSWORDS.owner },
  owner2: { email: 'owner2@tawla.local', password: SEED_PASSWORDS.owner },
  owner3: { email: 'owner3@tawla.local', password: SEED_PASSWORDS.owner },
  manager: { email: 'manager@tawla.local', password: SEED_PASSWORDS.staff },
  waiter: { email: 'waiter@tawla.local', password: SEED_PASSWORDS.staff },
  editor: { email: 'editor@tawla.local', password: SEED_PASSWORDS.staff },
  customer: { email: 'customer1@tawla.local', password: SEED_PASSWORDS.customer },
} as const;

export type UserKey = keyof typeof USERS;

const tokens = new Map<UserKey, string>();

/** Signs a seeded user in through Better Auth and returns the bearer token (cached per file). */
export async function tokenFor(user: UserKey): Promise<string> {
  const cached = tokens.get(user);
  if (cached) return cached;
  const result = await auth.api.signInEmail({ body: USERS[user] });
  if (!result.token) throw new Error(`sign-in of ${user} returned no token`);
  tokens.set(user, result.token);
  return result.token;
}

export interface CallOptions {
  method?: string;
  /** Sign in as this seeded user (bearer token). */
  as?: UserKey;
  body?: unknown;
  headers?: Record<string, string>;
  params?: Record<string, string | string[]>;
}

/** Calls a `route()` handler the way Next.js does and decodes the JSON response. */
export async function call<T = unknown>(
  handler: RouteHandler,
  path: string,
  options: CallOptions = {},
): Promise<{ status: number; body: T; headers: Headers }> {
  const headers = new Headers(options.headers);
  if (options.as) headers.set('authorization', `Bearer ${await tokenFor(options.as)}`);
  let body: string | undefined;
  if (options.body !== undefined) {
    headers.set('content-type', 'application/json');
    body = JSON.stringify(options.body);
  }
  const request = new Request(`${ORIGIN}${path}`, { method: options.method ?? 'GET', headers, body });
  const response = await handler(request, { params: Promise.resolve(options.params ?? {}) });
  const text = await response.text();
  return {
    status: response.status,
    body: (text === '' ? undefined : JSON.parse(text)) as T,
    headers: response.headers,
  };
}

export interface ErrorBody {
  error: { code: string; message: string; details?: Record<string, unknown> };
}
