import type { ZodTypeAny } from 'zod';

import { API_BASE, API_ORIGIN } from '@/lib/config';

/** Error thrown for every non-2xx answer (core envelope `{ error: { code, message, details } }`). */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Record<string, unknown> | undefined;
  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function isApiError(e: unknown): e is ApiError {
  return e instanceof Error && e.name === 'ApiError';
}

type QueryValue = string | number | boolean | null | undefined | (string | number)[];
export type Query = Record<string, QueryValue>;

export interface RequestOptions {
  query?: Query;
  body?: unknown;
  headers?: Record<string, string>;
  /** Dev-only shape check against a shared zod schema (logs a warning, never throws). */
  schema?: ZodTypeAny;
  signal?: AbortSignal;
  /** Send the bearer token (default true when one exists). */
  auth?: boolean;
}

interface ClientHooks {
  getToken: () => string | null;
  getLocale: () => string;
  onUnauthorized: () => void;
}
const hooks: ClientHooks = {
  getToken: () => null,
  getLocale: () => 'fr',
  onUnauthorized: () => undefined,
};

/** Wired once by the auth + i18n providers. */
export function configureApiClient(next: Partial<ClientHooks>): void {
  Object.assign(hooks, next);
}

export function authToken(): string | null {
  return hooks.getToken();
}

export function buildQuery(query?: Query): string {
  if (!query) return '';
  const parts: string[] = [];
  for (const [key, raw] of Object.entries(query)) {
    if (raw === undefined || raw === null || raw === '') continue;
    if (Array.isArray(raw)) {
      if (raw.length === 0) continue;
      parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(raw.join(','))}`);
    } else {
      parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(raw))}`);
    }
  }
  return parts.length ? `?${parts.join('&')}` : '';
}

export function apiUrl(path: string, query?: Query): string {
  return `${API_BASE}${path}${buildQuery(query)}`;
}

/**
 * The app authenticates with its bearer token only. Sign-in answers also set the web session cookie,
 * and React Native's fetch keeps and resends it by default: after the token is dropped (account
 * deleted, session revoked, offline sign-out) that stale cookie would act as the old user and make
 * every guest write fail the server's CSRF check. So never store or send cookies.
 */
export const NO_COOKIES = { credentials: 'omit' } as const;

function baseHeaders(auth: boolean): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Accept-Language': hooks.getLocale(),
  };
  const token = auth ? hooks.getToken() : null;
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function parseError(res: Response): Promise<ApiError> {
  let code = 'INTERNAL_ERROR';
  let message = `HTTP ${res.status}`;
  let details: Record<string, unknown> | undefined;
  try {
    const json = (await res.json()) as {
      error?: { code?: string; message?: string; details?: Record<string, unknown> };
      message?: string;
      code?: string;
    };
    if (json.error) {
      code = json.error.code ?? code;
      message = json.error.message ?? message;
      details = json.error.details;
    } else {
      // Better Auth answers `{ code, message }`.
      code = json.code ?? code;
      message = json.message ?? message;
    }
  } catch {
    // not JSON
  }
  if (res.status === 401 && code === 'INTERNAL_ERROR') code = 'UNAUTHORIZED';
  if (res.status === 429 && code === 'INTERNAL_ERROR') code = 'RATE_LIMITED';
  return new ApiError(res.status, code, message, details);
}

export async function request<T>(
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  path: string,
  opts: RequestOptions = {},
): Promise<T> {
  const headers = { ...baseHeaders(opts.auth !== false), ...opts.headers };
  let body: string | FormData | undefined;
  if (opts.body instanceof FormData) {
    body = opts.body;
  } else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  let res: Response;
  try {
    res = await fetch(path.startsWith('http') ? path : apiUrl(path, opts.query), {
      ...NO_COOKIES,
      method,
      headers,
      body,
      signal: opts.signal,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiError(0, 'NETWORK', (e as Error).message || 'Network request failed');
  }
  if (!res.ok) {
    const err = await parseError(res);
    if (res.status === 401 && headers.Authorization) hooks.onUnauthorized();
    throw err;
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const data: unknown = text ? JSON.parse(text) : undefined;
  if (opts.schema && __DEV__) {
    const parsed = opts.schema.safeParse(data);
    if (!parsed.success) {
      console.warn(`[api] ${method} ${path} does not match its schema`, parsed.error.issues[0]);
    }
  }
  return data as T;
}

export const api = {
  get: <T>(path: string, query?: Query, opts?: Omit<RequestOptions, 'query'>) =>
    request<T>('GET', path, { ...opts, query }),
  post: <T>(path: string, body?: unknown, opts?: RequestOptions) =>
    request<T>('POST', path, { ...opts, body }),
  patch: <T>(path: string, body?: unknown, opts?: RequestOptions) =>
    request<T>('PATCH', path, { ...opts, body }),
  del: <T>(path: string, body?: unknown, opts?: RequestOptions) =>
    request<T>('DELETE', path, { ...opts, body }),
};

/** Better Auth endpoints live under `/api/v1/auth/*`. Returns the parsed body and the bearer token. */
export async function authRequest<T>(
  path: string,
  body: unknown,
): Promise<{ data: T; token: string | null }> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/auth${path}`, {
      ...NO_COOKIES,
      method: 'POST',
      headers: {
        ...baseHeaders(true),
        'Content-Type': 'application/json',
        // Better Auth checks the origin of credentialed requests: send the server's own origin.
        Origin: API_ORIGIN,
      },
      body: JSON.stringify(body ?? {}),
    });
  } catch (e) {
    throw new ApiError(0, 'NETWORK', (e as Error).message || 'Network request failed');
  }
  if (!res.ok) throw await parseError(res);
  const data = (await res.json().catch(() => ({}))) as T & { token?: string };
  const token = res.headers.get('set-auth-token') ?? data.token ?? null;
  return { data, token };
}

export interface UploadResult {
  kind: string;
  thumb: string;
  card: string;
  full: string;
  width: number;
  height: number;
}

/** `POST /uploads` (multipart). `uri` is a local file from expo-image-picker. */
export async function uploadImage(
  uri: string,
  kind: 'review' | 'avatar',
  mimeType = 'image/jpeg',
): Promise<UploadResult> {
  const form = new FormData();
  const name = uri.split('/').pop() || `photo.${mimeType.split('/')[1] ?? 'jpg'}`;
  if (uri.startsWith('blob:') || uri.startsWith('data:')) {
    // Web: the picker returns a blob/data URL.
    const blob = await (await fetch(uri)).blob();
    form.append('file', blob, name);
  } else {
    // React Native's FormData accepts { uri, name, type } file parts.
    form.append('file', { uri, name, type: mimeType } as unknown as Blob);
  }
  form.append('kind', kind);
  return request<UploadResult>('POST', '/uploads', { body: form });
}
