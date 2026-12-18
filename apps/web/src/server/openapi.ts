/**
 * OpenAPI 3 document generated from the zod schemas of every `route()` handler.
 *
 * Nothing to register by hand: `/api/v1/openapi.json` discovers every `route.ts` under
 * `src/app/api` (webpack `require.context`), derives the URL from the file path
 * (`venues/[slug]/route.ts` → `/api/v1/venues/{slug}`) and reads `handler.routeMeta`.
 */
import {
  OpenAPIRegistry,
  OpenApiGeneratorV3,
  extendZodWithOpenApi,
  type RouteConfig,
} from '@asteasolutions/zod-to-openapi';
import { APP_NAME, errorEnvelopeSchema } from '@ordery/shared';
import type { AnyZodObject, ZodTypeAny } from 'zod';
import { isRouteHandler, type RouteMeta } from './route';

export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];

export interface DiscoveredRoute {
  method: HttpMethod;
  /** OpenAPI path, e.g. `/api/v1/venues/{slug}`. */
  path: string;
  meta: RouteMeta;
}

/**
 * `./v1/venues/[slug]/route.ts` (relative to `src/app/api`) → `/api/v1/venues/{slug}`.
 * Route groups `(name)` are dropped; catch-alls `[...all]` become `{all}`.
 */
export function filePathToApiPath(file: string): string {
  const segments = file
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/\/?route\.(ts|tsx|js|mjs)$/, '')
    .split('/')
    .filter((segment) => segment && !(segment.startsWith('(') && segment.endsWith(')')))
    .map((segment) => {
      const match = /^\[(?:\.\.\.)?(.+)\]$/.exec(segment.replace(/^\[\[(.+)\]\]$/, '[$1]'));
      return match ? `{${match[1]}}` : segment;
    });
  return `/api/${segments.join('/')}`.replace(/\/$/, '');
}

/** Collects the `route()` handlers exported by route modules (`{ './v1/me/route.ts': module }`). */
export function discoverRoutes(modules: Record<string, Record<string, unknown>>): DiscoveredRoute[] {
  const found: DiscoveredRoute[] = [];
  for (const [file, exports] of Object.entries(modules)) {
    const path = filePathToApiPath(file);
    for (const method of HTTP_METHODS) {
      const handler = exports[method];
      if (isRouteHandler(handler) && !handler.routeMeta.hidden) {
        found.push({ method, path, meta: handler.routeMeta });
      }
    }
  }
  return found.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
}

function isZodObject(schema: ZodTypeAny | undefined): schema is AnyZodObject {
  return (schema as { _def?: { typeName?: string } } | undefined)?._def?.typeName === 'ZodObject';
}

/** Unwraps `ZodEffects` (refined objects) so query / params can still be documented. */
function objectOf(schema: ZodTypeAny | undefined): AnyZodObject | undefined {
  let current: ZodTypeAny | undefined = schema;
  for (let depth = 0; depth < 5 && current; depth += 1) {
    if (isZodObject(current)) return current;
    const def = (current as { _def?: { typeName?: string; schema?: ZodTypeAny; innerType?: ZodTypeAny } })._def;
    current = def?.typeName === 'ZodEffects' ? def.schema : def?.innerType;
  }
  return undefined;
}

/**
 * The generator calls `.openapi()` on every params / query field, a method the library normally
 * adds with `extendZodWithOpenApi(z)`. Several physical copies of zod are installed (the app's,
 * `@ordery/shared`'s…), so instead of extending one import we extend whichever copy built the
 * schema, found through its prototype chain. Idempotent per copy.
 */
function ensureOpenApiMethods(schema: AnyZodObject): void {
  const extendCopyOf = (target: ZodTypeAny) => {
    // The last prototype before Object.prototype is that copy's `ZodType.prototype`.
    let base = Object.getPrototypeOf(target) as { constructor: unknown; openapi?: unknown } | null;
    for (let next = base; next && next !== Object.prototype; next = Object.getPrototypeOf(next) as typeof base) {
      base = next;
    }
    if (!base || base === Object.prototype || typeof base.openapi !== 'undefined') return;
    // Only `ZodObject.prototype.{deepPartial,pick,omit}` are wrapped on the second member; for a
    // non-object field we do not have that constructor, and those wrappers are irrelevant here.
    const objectCtor = isZodObject(target) ? target.constructor : { prototype: {} };
    extendZodWithOpenApi({ ZodType: base.constructor, ZodObject: objectCtor } as unknown as Parameters<
      typeof extendZodWithOpenApi
    >[0]);
  };
  extendCopyOf(schema);
  for (const field of Object.values(schema.shape as Record<string, ZodTypeAny>)) extendCopyOf(field);
}

const ERROR_DESCRIPTIONS: Record<number, string> = {
  401: 'Authentication required',
  403: 'Not allowed',
  404: 'Not found',
  422: 'Validation error',
  429: 'Rate limited',
};

function tagOf(path: string): string {
  const [, , , first, second] = path.split('/');
  if (first === 'biz' || first === 'admin') return second ? `${first}:${second.replace(/[{}]/g, '')}` : first;
  return first ?? 'misc';
}

function toRouteConfig(route: DiscoveredRoute): RouteConfig {
  const { meta } = route;
  const errorContent = { 'application/json': { schema: errorEnvelopeSchema } };
  const responses: RouteConfig['responses'] = {
    [String(meta.status)]: meta.response
      ? { description: 'Success', content: { 'application/json': { schema: meta.response } } }
      : { description: 'Success' },
    422: { description: ERROR_DESCRIPTIONS[422] ?? '', content: errorContent },
  };
  if (meta.auth !== 'public') {
    responses[401] = { description: ERROR_DESCRIPTIONS[401] ?? '', content: errorContent };
    responses[403] = { description: ERROR_DESCRIPTIONS[403] ?? '', content: errorContent };
  }
  if (route.path.includes('{')) responses[404] = { description: ERROR_DESCRIPTIONS[404] ?? '', content: errorContent };
  if (meta.rateLimit) responses[429] = { description: ERROR_DESCRIPTIONS[429] ?? '', content: errorContent };

  const request: NonNullable<RouteConfig['request']> = {};
  const params = objectOf(meta.params);
  const query = objectOf(meta.query);
  if (params) ensureOpenApiMethods(params);
  if (query) ensureOpenApiMethods(query);
  if (params) request.params = params;
  if (query) request.query = query;
  if (meta.body) request.body = { required: true, content: { 'application/json': { schema: meta.body } } };

  return {
    method: route.method.toLowerCase() as RouteConfig['method'],
    path: route.path,
    summary: meta.summary,
    description:
      [meta.description, meta.auth === 'admin' ? 'Admin only.' : null].filter(Boolean).join(' ') || undefined,
    tags: meta.tags ? [...meta.tags] : [tagOf(route.path)],
    security: meta.auth === 'public' ? undefined : [{ bearerAuth: [] }, { cookieAuth: [] }],
    request,
    responses,
  };
}

/** Builds the OpenAPI document for a set of discovered routes. */
export function buildOpenApiDocument(routes: DiscoveredRoute[], serverUrl: string) {
  const registry = new OpenAPIRegistry();
  registry.registerComponent('securitySchemes', 'bearerAuth', {
    type: 'http',
    scheme: 'bearer',
    description: 'Session token returned in the `set-auth-token` header of the sign-in endpoints (mobile).',
  });
  registry.registerComponent('securitySchemes', 'cookieAuth', {
    type: 'apiKey',
    in: 'cookie',
    name: 'ordery.session_token',
    description: 'Cookie session (web).',
  });

  // A schema the generator cannot express (exotic zod type) must not take the whole document down:
  // each route is test-generated on its own and skipped (and reported) when it fails.
  const skipped: string[] = [];
  for (const route of routes) {
    try {
      const config = toRouteConfig(route);
      const probe = new OpenAPIRegistry();
      probe.registerPath(config);
      new OpenApiGeneratorV3(probe.definitions).generateDocument({
        openapi: '3.0.3',
        info: { title: 'probe', version: '0' },
      });
      registry.registerPath(config);
    } catch (error) {
      skipped.push(`${route.method} ${route.path}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  const generator = new OpenApiGeneratorV3(registry.definitions);
  const document = generator.generateDocument({
    openapi: '3.0.3',
    info: {
      title: `${APP_NAME} API`,
      version: '1.0.0',
      description:
        'REST API of the Ordery platform. Money is always an integer in millimes (1 DT = 1000). ' +
        'Errors use the envelope `{ error: { code, message, details? } }`. Lists paginate with an opaque `cursor`. ' +
        'Authentication endpoints live under `/api/v1/auth/*` (Better Auth).',
    },
    servers: [{ url: serverUrl }],
  });
  return skipped.length > 0 ? { ...document, 'x-skipped-routes': skipped } : document;
}
