/**
 * `route()` — the one wrapper every `/api/v1/*` route handler is built with. It gives the handler
 * typed, zod-validated `params` / `query` / `body`, the caller (`auth`), a request id, a request
 * logger and the (mockable) current time, and it enforces auth mode, CSRF and rate limits.
 * Everything thrown becomes the uniform envelope `{ error: { code, message, details? } }`.
 *
 *   // src/app/api/v1/biz/venues/[venueId]/menus/route.ts
 *   export const POST = route({
 *     summary: 'Create a menu',
 *     tags: ['biz:menu'],
 *     auth: 'user',
 *     params: z.object({ venueId: idSchema }),
 *     body: menuCreateSchema,
 *     response: menuDtoSchema,
 *     status: 201,
 *     handler: async ({ params, body, auth }) => {
 *       const venue = await requireVenueAccess(auth, params.venueId, 'menu:write');
 *       await assertPlanLimit(venue.businessId, 'menus', { venueId: venue.id });
 *       return createMenu(venue.id, body);
 *     },
 *   });
 */
import { randomUUID } from 'node:crypto';
import type { Logger } from 'pino';
import type { ZodTypeAny, z } from 'zod';
import { getAuthContext, type AuthContext, type AuthUser } from './auth/context';
import { nowOverrideFromHeaders } from './clock';
import { requestContext } from './context';
import { assertCsrf } from './csrf';
import { ApiError, errorResponse, isZodError, toApiError, zodDetails } from './errors';
import { logger } from './logger';
import { clientIp, enforceRateLimit, type RateLimitRule } from './rate-limit';

export type AuthMode = 'public' | 'user' | 'admin';

type Output<S> = S extends ZodTypeAny ? z.output<S> : undefined;

export interface RouteContext<P, Q, B, A extends AuthMode> {
  /** The raw request (use it for `formData()`, headers, `signal`…). */
  request: Request;
  /** Dynamic segments, validated by `params`. */
  params: P;
  /** Query string, validated by `query` (repeated keys are joined with commas). */
  query: Q;
  /** JSON body, validated by `body`. */
  body: B;
  /** Caller, memberships and the `Actor` for `can()` / `authorize()`. */
  auth: AuthContext;
  /** Signed-in user: never null when `auth` is `'user'` or `'admin'`. */
  user: A extends 'public' ? AuthUser | null : AuthUser;
  requestId: string;
  /** Request logger (carries `requestId`). */
  log: Logger;
  /** Current time, mockable in tests (same value as `now()` from `@/server/clock`). */
  now: Date;
  ip: string;
  url: URL;
}

export interface RouteConfig<
  PS extends ZodTypeAny | undefined,
  QS extends ZodTypeAny | undefined,
  BS extends ZodTypeAny | undefined,
  A extends AuthMode,
  R,
> {
  /** `public`: anyone (guests included) · `user`: signed-in, not banned · `admin`: platform admin. */
  auth: A;
  params?: PS;
  query?: QS;
  /** JSON body schema. Omit it for multipart uploads and read `request.formData()` yourself. */
  body?: BS;
  /**
   * Largest request body accepted, in bytes (413 above it). Default: `JSON_BODY_MAX_BYTES` with a
   * `body` schema, `RAW_BODY_MAX_BYTES` when the handler reads the request itself (multipart).
   */
  maxBodyBytes?: number;
  /** Rate limit budget (see `RATE_LIMITS`); keyed by user when signed in, else by IP. */
  rateLimit?: RateLimitRule;
  /** Set `false` to skip the CSRF origin check (webhooks called by third parties). */
  csrf?: boolean;
  /** Status of successful JSON responses (default 200). */
  status?: number;
  /** `Cache-Control` of successful responses (default `no-store`). */
  cacheControl?: string;
  // ── OpenAPI ──
  summary?: string;
  description?: string;
  tags?: readonly string[];
  /** Schema of the successful JSON response (documentation only, not enforced at runtime). */
  response?: ZodTypeAny;
  /** Hide from `/api/v1/openapi.json`. */
  hidden?: boolean;
  /** Return data (sent as JSON), a `Response` (sent as is) or nothing (204). */
  handler: (ctx: RouteContext<Output<PS>, Output<QS>, Output<BS>, A>) => Promise<R | Response> | R | Response;
}

/** What `/api/v1/openapi.json` needs to know about a handler. */
export interface RouteMeta {
  auth: AuthMode;
  params?: ZodTypeAny;
  query?: ZodTypeAny;
  body?: ZodTypeAny;
  response?: ZodTypeAny;
  status: number;
  summary?: string;
  description?: string;
  tags?: readonly string[];
  hidden: boolean;
  rateLimit?: RateLimitRule;
}

/** Second argument Next.js passes to route handlers (`params` is a promise since Next 15). */
export type SegmentData = { params: Promise<Record<string, string | string[] | undefined>> };

export interface RouteHandler {
  (request: Request, segment: SegmentData): Promise<Response>;
  /** Metadata read by the OpenAPI generator. */
  routeMeta: RouteMeta;
}

function parseWith<S extends ZodTypeAny>(schema: S, value: unknown, source: 'body' | 'query' | 'params'): z.output<S> {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data as z.output<S>;
  throw new ApiError('VALIDATION_ERROR', undefined, { details: zodDetails(parsed.error, source) });
}

function queryObject(url: URL): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of new Set(url.searchParams.keys())) {
    out[key] = url.searchParams.getAll(key).join(',');
  }
  return out;
}

/** Default cap of JSON request bodies (the largest legitimate one is a full menu import). */
export const JSON_BODY_MAX_BYTES = 1024 * 1024;
/** Default cap of bodies a handler reads itself: one 8 MB image plus multipart framing. */
export const RAW_BODY_MAX_BYTES = 9 * 1024 * 1024;

function bodyTooLarge(maxBytes: number): ApiError {
  return new ApiError('VALIDATION_ERROR', 'Request body too large', {
    status: 413,
    details: { reason: 'body_too_large', maxBytes },
  });
}

/**
 * The request with its body capped at `maxBytes`: a declared `Content-Length` above the cap is
 * refused at once, and a body that turns out longer (no or wrong length) fails while it is read,
 * so nothing larger is ever buffered.
 */
export function withBodyLimit(request: Request, maxBytes: number): Request {
  if (Number(request.headers.get('content-length') ?? 0) > maxBytes) throw bodyTooLarge(maxBytes);
  if (!request.body) return request;
  let seen = 0;
  const limited = request.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        seen += chunk.byteLength;
        if (seen > maxBytes) controller.error(bodyTooLarge(maxBytes));
        else controller.enqueue(chunk);
      },
    }),
  );
  return new Request(request.url, {
    method: request.method,
    headers: request.headers,
    body: limited,
    signal: request.signal,
    duplex: 'half',
  } as RequestInit);
}

async function readJsonBody(request: Request, maxBytes: number): Promise<unknown> {
  let text: string;
  try {
    text = await request.text();
  } catch (error) {
    // The capped stream failed: report the cap, not a generic error.
    throw error instanceof ApiError ? error : bodyTooLarge(maxBytes);
  }
  if (text.trim() === '') return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ApiError('BAD_REQUEST', 'Request body must be valid JSON');
  }
}

const REQUEST_ID_PATTERN = /^[\w.-]{8,100}$/;

function requestIdOf(request: Request): string {
  const incoming = request.headers.get('x-request-id');
  return incoming && REQUEST_ID_PATTERN.test(incoming) ? incoming : randomUUID();
}

function jsonResponse(data: unknown, status: number, headers: Headers): Response {
  if (data === undefined || data === null) return new Response(null, { status: status === 200 ? 204 : status, headers });
  headers.set('content-type', 'application/json; charset=utf-8');
  return new Response(JSON.stringify(data), { status, headers });
}

export function route<
  PS extends ZodTypeAny | undefined = undefined,
  QS extends ZodTypeAny | undefined = undefined,
  BS extends ZodTypeAny | undefined = undefined,
  A extends AuthMode = AuthMode,
  R = unknown,
>(config: RouteConfig<PS, QS, BS, A, R>): RouteHandler {
  const handle = async (request: Request, segment: SegmentData): Promise<Response> => {
    const startedAt = Date.now();
    const requestId = requestIdOf(request);
    const url = new URL(request.url);
    const method = request.method.toUpperCase();
    const reqLog = logger.child({ requestId, method, path: url.pathname });
    const nowOverride = nowOverrideFromHeaders(request.headers);

    return requestContext.run({ requestId, nowOverride, log: reqLog }, async () => {
      let userId: string | null = null;
      try {
        if (config.csrf !== false) assertCsrf(request);

        const auth = await getAuthContext(request);
        userId = auth.user?.id ?? null;
        const ip = clientIp(request.headers);
        const currentNow = nowOverride ? new Date(nowOverride.getTime()) : new Date();

        if (config.rateLimit) {
          const by = config.rateLimit.by ?? 'auto';
          const identity =
            by === 'ip' ? `ip:${ip}` : auth.user ? `u:${auth.user.id}` : by === 'user' ? null : `ip:${ip}`;
          // `by: 'user'` budgets only apply once we know who is calling (guests are rejected below).
          if (identity) {
            const name = config.rateLimit.name ?? `${method} ${url.pathname}`;
            // Real time on purpose: a mocked clock must not let tests (or anyone) reset windows.
            await enforceRateLimit({ ...config.rateLimit, name }, identity);
          }
        }

        if (config.auth !== 'public') {
          if (!auth.user) throw new ApiError('UNAUTHORIZED');
          if (auth.user.banned) throw new ApiError('FORBIDDEN', 'This account is suspended');
          if (config.auth === 'admin' && auth.user.role !== 'admin') throw new ApiError('FORBIDDEN');
        }
        // Impersonation is read-only (spec §10). No endpoint creates such sessions any more; this
        // also covers those issued earlier or inserted by hand.
        if (auth.session?.impersonatedBy && method !== 'GET' && method !== 'HEAD') {
          throw new ApiError('FORBIDDEN', 'An impersonated session is read-only');
        }

        const maxBodyBytes = config.maxBodyBytes ?? (config.body ? JSON_BODY_MAX_BYTES : RAW_BODY_MAX_BYTES);
        const limited = method === 'GET' || method === 'HEAD' ? request : withBodyLimit(request, maxBodyBytes);
        const rawParams = (await segment?.params) ?? {};
        const params = (config.params ? parseWith(config.params, rawParams, 'params') : undefined) as Output<PS>;
        const query = (config.query ? parseWith(config.query, queryObject(url), 'query') : undefined) as Output<QS>;
        const body = (
          config.body ? parseWith(config.body, await readJsonBody(limited, maxBodyBytes), 'body') : undefined
        ) as Output<BS>;

        const result = await config.handler({
          request: limited,
          params,
          query,
          body,
          auth,
          user: auth.user as RouteContext<Output<PS>, Output<QS>, Output<BS>, A>['user'],
          requestId,
          log: reqLog,
          now: currentNow,
          ip,
          url,
        });

        let response: Response;
        if (result instanceof Response) {
          response = result;
          try {
            response.headers.set('x-request-id', requestId);
          } catch {
            // immutable headers (e.g. Response.redirect): leave as is
          }
        } else {
          const headers = new Headers({
            'x-request-id': requestId,
            'cache-control': config.cacheControl ?? 'no-store',
          });
          response = jsonResponse(result, config.status ?? 200, headers);
        }
        reqLog.info({ status: response.status, ms: Date.now() - startedAt, userId }, 'request completed');
        return response;
      } catch (thrown) {
        const error = isZodError(thrown)
          ? new ApiError('VALIDATION_ERROR', undefined, { details: zodDetails(thrown), cause: thrown })
          : toApiError(thrown);
        const fields = { status: error.status, code: error.code, ms: Date.now() - startedAt, userId };
        if (error.status >= 500) reqLog.error({ ...fields, err: thrown }, 'request failed');
        else reqLog.info(fields, 'request rejected');
        return errorResponse(error, requestId);
      }
    });
  };

  const handler = handle as RouteHandler;
  handler.routeMeta = {
    auth: config.auth,
    params: config.params,
    query: config.query,
    body: config.body,
    response: config.response,
    status: config.status ?? 200,
    summary: config.summary,
    description: config.description,
    tags: config.tags,
    hidden: config.hidden ?? false,
    rateLimit: config.rateLimit,
  };
  return handler;
}

/** Type guard used by the OpenAPI generator on the exports of a route module. */
export function isRouteHandler(value: unknown): value is RouteHandler {
  return typeof value === 'function' && 'routeMeta' in value;
}
