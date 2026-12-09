import { env } from '@/server/env';
import { buildOpenApiDocument, discoverRoutes } from '@/server/openapi';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// webpack: every `route.ts` under src/app/api (this file excluded, loaded lazily on first call).
declare const require: {
  context(
    directory: string,
    useSubdirectories: boolean,
    regExp: RegExp,
    mode?: 'sync' | 'lazy',
  ): { keys(): string[]; (id: string): Promise<Record<string, unknown>> };
};

let cached: unknown;

async function loadDocument(): Promise<unknown> {
  const context = require.context('../..', true, /^\.\/(?!v1\/openapi\.json\/).*route\.ts$/, 'lazy');
  const modules: Record<string, Record<string, unknown>> = {};
  await Promise.all(
    context.keys().map(async (key) => {
      modules[key] = await context(key);
    }),
  );
  return buildOpenApiDocument(discoverRoutes(modules), env.appUrl);
}

/** OpenAPI 3 document of every `route()` handler, generated from their zod schemas. */
export async function GET(): Promise<Response> {
  // Routes cannot change in a production build: generate once. In dev, regenerate on each call.
  const document = env.isProduction ? (cached ??= await loadDocument()) : await loadDocument();
  return Response.json(document, {
    headers: { 'cache-control': env.isProduction ? 'public, max-age=300' : 'no-store' },
  });
}
