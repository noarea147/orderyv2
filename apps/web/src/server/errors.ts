import { errorBody, type ApiErrorCode, type ErrorEnvelope } from '@ordery/shared';
import type { ZodError } from 'zod';

/** HTTP status of each error code of `@ordery/shared` `API_ERROR_CODES`. */
export const ERROR_STATUS: Record<ApiErrorCode, number> = {
  BAD_REQUEST: 400,
  VALIDATION_ERROR: 422,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  PLAN_LIMIT: 402,
  PLAN_FEATURE: 402,
  BOOST_CAP_REACHED: 409,
  ORDERING_DISABLED: 409,
  VENUE_CLOSED: 409,
  ITEM_UNAVAILABLE: 409,
  INVALID_TRANSITION: 409,
  SLOT_TOO_SMALL: 422,
  SHORT_FORMAT_PRECISION: 422,
  PAYMENT_FAILED: 402,
  PROFANITY: 422,
  INTERNAL_ERROR: 500,
};

const DEFAULT_MESSAGES: Record<ApiErrorCode, string> = {
  BAD_REQUEST: 'Bad request',
  VALIDATION_ERROR: 'Invalid input',
  UNAUTHORIZED: 'Authentication required',
  FORBIDDEN: 'You do not have access to this resource',
  NOT_FOUND: 'Not found',
  CONFLICT: 'Conflict',
  RATE_LIMITED: 'Too many requests',
  PLAN_LIMIT: 'Plan limit reached',
  PLAN_FEATURE: 'This feature is not included in your plan',
  BOOST_CAP_REACHED: 'No boost slot available for these dates',
  ORDERING_DISABLED: 'This venue is not taking orders',
  VENUE_CLOSED: 'This venue is closed',
  ITEM_UNAVAILABLE: 'An item is no longer available',
  INVALID_TRANSITION: 'This status change is not allowed',
  SLOT_TOO_SMALL: 'slot too small, reprint needed',
  SHORT_FORMAT_PRECISION: 'This price cannot be shown in the short format',
  PAYMENT_FAILED: 'Payment failed',
  PROFANITY: 'Please rephrase: inappropriate language detected',
  INTERNAL_ERROR: 'Internal error',
};

export interface ApiErrorOptions {
  /** Machine-readable context returned to the client under `error.details`. */
  details?: unknown;
  /** Override the default HTTP status of the code. */
  status?: number;
  /** Extra response headers (e.g. `Retry-After`). */
  headers?: Record<string, string>;
  cause?: unknown;
}

/**
 * The only error route handlers should throw on purpose. It becomes
 * `{ error: { code, message, details? } }` with the matching HTTP status.
 *
 *   throw new ApiError('NOT_FOUND', 'Venue not found');
 *   throw new ApiError('CONFLICT', 'Slug already taken', { details: { field: 'slug' } });
 */
export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  readonly details?: unknown;
  readonly headers?: Record<string, string>;

  constructor(code: ApiErrorCode, message?: string, options: ApiErrorOptions = {}) {
    super(message ?? DEFAULT_MESSAGES[code], options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'ApiError';
    this.code = code;
    this.status = options.status ?? ERROR_STATUS[code];
    this.details = options.details;
    this.headers = options.headers;
  }

  toBody(): ErrorEnvelope {
    return errorBody(this.code, this.message, this.details);
  }
}

// Shorthands for the common cases.
export const badRequest = (message?: string, details?: unknown) => new ApiError('BAD_REQUEST', message, { details });
export const unauthorized = (message?: string) => new ApiError('UNAUTHORIZED', message);
export const forbidden = (message?: string) => new ApiError('FORBIDDEN', message);
export const notFound = (message?: string) => new ApiError('NOT_FOUND', message);
export const conflict = (message?: string, details?: unknown) => new ApiError('CONFLICT', message, { details });

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * Duck-typed on purpose: the monorepo holds several physical copies of zod 3 (web, shared,
 * zod-to-openapi), so `instanceof ZodError` is false for errors thrown by `@ordery/shared` schemas.
 */
export function isZodError(error: unknown): error is ZodError {
  return (
    error instanceof Error &&
    error.name === 'ZodError' &&
    Array.isArray((error as { issues?: unknown }).issues)
  );
}

function isApiErrorCode(value: unknown): value is ApiErrorCode {
  return typeof value === 'string' && value in ERROR_STATUS;
}

/** `details` of a validation error: where it failed + zod's flattened messages. */
export function zodDetails(error: ZodError, source?: 'body' | 'query' | 'params') {
  const flat = error.flatten();
  return {
    ...(source ? { source } : {}),
    formErrors: flat.formErrors,
    fieldErrors: flat.fieldErrors,
    issues: error.issues.map((issue) => ({
      path: issue.path.join('.'),
      code: issue.code,
      message: issue.message,
    })),
  };
}

/**
 * Converts anything thrown into an `ApiError`:
 * zod errors → 422 `VALIDATION_ERROR`; shared domain errors carrying a known `.code`
 * (`ForbiddenError`, `PhysicalMenuError` `SLOT_TOO_SMALL`…) keep their code; Prisma `P2002` →
 * `CONFLICT`, `P2025` → `NOT_FOUND`; everything else → 500 `INTERNAL_ERROR` (message hidden).
 */
export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (isZodError(error)) {
    return new ApiError('VALIDATION_ERROR', undefined, { details: zodDetails(error), cause: error });
  }
  if (isRecord(error)) {
    const code = error.code;
    if (code === 'P2002') {
      const target = isRecord(error.meta) ? error.meta.target : undefined;
      return new ApiError('CONFLICT', 'This value is already in use', {
        details: target === undefined ? undefined : { target },
        cause: error,
      });
    }
    if (code === 'P2025') return new ApiError('NOT_FOUND', undefined, { cause: error });
    if (code === 'P2003') return new ApiError('CONFLICT', 'Referenced record does not exist', { cause: error });
    if (isApiErrorCode(code) && code !== 'INTERNAL_ERROR' && error instanceof Error) {
      return new ApiError(code, error.message, {
        details: 'details' in error ? error.details : undefined,
        cause: error,
      });
    }
  }
  return new ApiError('INTERNAL_ERROR', undefined, { cause: error });
}

/** JSON `Response` with the uniform error envelope. */
export function errorResponse(error: ApiError, requestId?: string): Response {
  const headers = new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  if (requestId) headers.set('x-request-id', requestId);
  for (const [key, value] of Object.entries(error.headers ?? {})) headers.set(key, value);
  return new Response(JSON.stringify(error.toBody()), { status: error.status, headers });
}
