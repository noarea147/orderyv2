/**
 * Typed fetch client for `/api/v1` (browser and server components alike).
 *
 *   const me = await api.get<Me>('/me');
 *   const menu = await api.post<MenuDto>(`/biz/venues/${id}/menus`, body);
 *   const page = await api.get('/venues', { query: { q: 'matcha', limit: 20 }, schema: paginatedSchema(venueCardSchema) });
 *
 * Failures throw `ApiClientError` carrying the server envelope `{ error: { code, message, details } }`.
 * Cookies are always sent (`credentials: 'include'`), which is what authenticates web requests.
 */
import type { ApiErrorCode } from '@ordery/shared';

export const API_BASE = '/api/v1';

export type QueryValue = string | number | boolean | null | undefined | readonly (string | number)[];

export interface ApiRequestOptions<T = unknown> {
  query?: Record<string, QueryValue>;
  /** JSON body (objects are serialised) or `FormData` (uploads). */
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /** Validate / parse the response with a zod schema (anything with `.parse`). */
  schema?: { parse(data: unknown): T };
  /** Passed through to `fetch` (e.g. `{ next: { tags: ['menu'] } }` on the server). */
  init?: RequestInit;
}

export class ApiClientError extends Error {
  readonly code: ApiErrorCode | 'NETWORK_ERROR' | 'INVALID_RESPONSE';
  readonly status: number;
  readonly details?: unknown;
  readonly requestId?: string;

  constructor(
    code: ApiClientError['code'],
    message: string,
    status: number,
    details?: unknown,
    requestId?: string,
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.code = code;
    this.status = status;
    this.details = details;
    this.requestId = requestId;
  }

  /** Per-field messages of a `VALIDATION_ERROR` (`details.fieldErrors`), first message of each. */
  get fieldErrors(): Record<string, string> {
    const out: Record<string, string> = {};
    const raw = (this.details as { fieldErrors?: Record<string, string[] | undefined> } | undefined)?.fieldErrors;
    for (const [field, messages] of Object.entries(raw ?? {})) {
      if (messages?.[0]) out[field] = messages[0];
    }
    return out;
  }
}

export function isApiClientError(error: unknown): error is ApiClientError {
  return error instanceof ApiClientError;
}

/** i18n key (namespace `errors`) that best explains an error to the user. */
export function errorMessageKey(error: unknown): string {
  if (!isApiClientError(error)) return 'errors.generic';
  switch (error.code) {
    case 'NETWORK_ERROR':
      return 'errors.network';
    case 'UNAUTHORIZED':
      return 'errors.unauthorized';
    case 'FORBIDDEN':
      return 'errors.forbidden';
    case 'NOT_FOUND':
      return 'errors.notFound';
    case 'VALIDATION_ERROR':
      return 'errors.validation';
    case 'RATE_LIMITED':
      return 'errors.rateLimited';
    case 'PLAN_LIMIT':
      return 'errors.planLimit';
    case 'PLAN_FEATURE':
      return 'errors.planFeature';
    case 'VENUE_CLOSED':
      return 'errors.venueClosed';
    case 'ORDERING_DISABLED':
      return 'errors.orderingDisabled';
    case 'BOOST_CAP_REACHED':
      return 'errors.boostCapReached';
    case 'PAYMENT_FAILED':
      return 'errors.paymentFailed';
    default:
      return 'errors.generic';
  }
}

function buildUrl(path: string, query?: Record<string, QueryValue>): string {
  const base = /^https?:\/\//.test(path) || path.startsWith('/api/') ? path : `${API_BASE}${path.startsWith('/') ? '' : '/'}${path}`;
  if (!query) return base;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) {
      if (value.length > 0) params.set(key, value.join(','));
    } else params.set(key, String(value));
  }
  const qs = params.toString();
  return qs ? `${base}${base.includes('?') ? '&' : '?'}${qs}` : base;
}

/** On the server, relative URLs need an origin. */
function absolute(url: string): string {
  if (typeof window !== 'undefined' || /^https?:\/\//.test(url)) return url;
  const origin = (process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
  return `${origin}${url}`;
}

export async function apiRequest<T = unknown>(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  options: ApiRequestOptions<T> = {},
): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json', ...options.headers };
  let body: BodyInit | undefined;
  if (options.body !== undefined && options.body !== null) {
    if (typeof FormData !== 'undefined' && options.body instanceof FormData) {
      body = options.body; // the browser sets the multipart boundary
    } else {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(options.body);
    }
  }

  let response: Response;
  try {
    response = await fetch(absolute(buildUrl(path, options.query)), {
      ...options.init,
      method,
      headers,
      body,
      credentials: 'include',
      signal: options.signal,
    });
  } catch (error) {
    if ((error as { name?: string }).name === 'AbortError') throw error;
    throw new ApiClientError('NETWORK_ERROR', 'Network error', 0);
  }

  const requestId = response.headers.get('x-request-id') ?? undefined;
  if (response.status === 204) return undefined as T;

  const text = await response.text();
  let data: unknown;
  try {
    data = text === '' ? undefined : JSON.parse(text);
  } catch {
    data = undefined;
  }

  if (!response.ok) {
    const envelope = (data as { error?: { code?: string; message?: string; details?: unknown } } | undefined)?.error;
    throw new ApiClientError(
      (envelope?.code as ApiErrorCode | undefined) ?? (response.status >= 500 ? 'INTERNAL_ERROR' : 'BAD_REQUEST'),
      envelope?.message ?? `Request failed (${response.status})`,
      response.status,
      envelope?.details,
      requestId,
    );
  }

  if (options.schema) {
    try {
      return options.schema.parse(data);
    } catch (error) {
      throw new ApiClientError('INVALID_RESPONSE', 'Unexpected response from the server', response.status, error, requestId);
    }
  }
  return data as T;
}

export const api = {
  get: <T = unknown>(path: string, options?: Omit<ApiRequestOptions<T>, 'body'>) => apiRequest<T>('GET', path, options),
  post: <T = unknown>(path: string, body?: unknown, options?: ApiRequestOptions<T>) =>
    apiRequest<T>('POST', path, { ...options, body }),
  put: <T = unknown>(path: string, body?: unknown, options?: ApiRequestOptions<T>) =>
    apiRequest<T>('PUT', path, { ...options, body }),
  patch: <T = unknown>(path: string, body?: unknown, options?: ApiRequestOptions<T>) =>
    apiRequest<T>('PATCH', path, { ...options, body }),
  delete: <T = unknown>(path: string, options?: ApiRequestOptions<T>) => apiRequest<T>('DELETE', path, options),
  /** Uploads an image through `POST /uploads`; returns `{ thumb, card, full, width, height, kind }`. */
  upload: (file: Blob, kind: string, signal?: AbortSignal) => {
    const form = new FormData();
    form.set('kind', kind);
    form.set('file', file);
    return apiRequest<{ thumb: string; card: string; full: string; width: number; height: number; kind: string }>(
      'POST',
      '/uploads',
      { body: form, signal },
    );
  },
};
