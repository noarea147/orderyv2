import { randomBytes } from 'node:crypto';
import { prisma } from '@ordery/db';
import { SEED_PASSWORDS } from '@ordery/db/seed-constants';
import { auth } from '@/server/auth/auth';
import type { RouteHandler } from '@/server/route';

export const ORIGIN = 'http://localhost:3000';

export const USERS = {
  admin: { email: 'admin@ordery.local', password: SEED_PASSWORDS.admin },
  owner1: { email: 'owner1@ordery.local', password: SEED_PASSWORDS.owner },
  owner2: { email: 'owner2@ordery.local', password: SEED_PASSWORDS.owner },
  owner3: { email: 'owner3@ordery.local', password: SEED_PASSWORDS.owner },
  manager: { email: 'manager@ordery.local', password: SEED_PASSWORDS.staff },
  waiter: { email: 'waiter@ordery.local', password: SEED_PASSWORDS.staff },
  editor: { email: 'editor@ordery.local', password: SEED_PASSWORDS.staff },
  customer: { email: 'customer1@ordery.local', password: SEED_PASSWORDS.customer },
} as const;

export type UserKey = keyof typeof USERS;

/**
 * An image as `POST /uploads` would return it for this user (the upload record exists, no file is
 * written): the only kind of image the write routes accept.
 */
export async function uploadedImage(userId: string, folder = 'photo') {
  const keyBase = `${folder}/2026/11/${randomBytes(12).toString('hex')}`;
  await prisma.upload.create({ data: { keyBase, userId } });
  const url = (size: string) => `${ORIGIN}/api/files/${keyBase}-${size}.webp`;
  return { thumb: url('thumb'), card: url('card'), full: url('full') };
}

export async function seededUserId(user: UserKey): Promise<string> {
  return (await prisma.user.findUniqueOrThrow({ where: { email: USERS[user].email } })).id;
}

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
