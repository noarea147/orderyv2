import { prisma } from '@ordery/db';
import { logger } from '@/server/logger';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Liveness + database ping. 200 `{ status: 'ok' }`, or 503 `{ status: 'degraded' }` when the DB is down. */
export async function GET(): Promise<Response> {
  let db = false;
  try {
    await prisma.$queryRaw`SELECT 1`;
    db = true;
  } catch (error) {
    logger.error({ err: error }, 'health check: database unreachable');
  }
  const body = {
    status: db ? 'ok' : 'degraded',
    db,
    time: new Date().toISOString(),
    version: process.env.APP_VERSION ?? process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.npm_package_version ?? 'dev',
  };
  return Response.json(body, { status: db ? 200 : 503, headers: { 'cache-control': 'no-store' } });
}
