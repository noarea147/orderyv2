/**
 * Vitest global setup: an isolated, freshly seeded `ordery_test` database.
 *
 *  1. If no PostgreSQL answers on the DATABASE_URL host/port, start the embedded one (and stop it
 *     again in teardown — a server that was already running is left alone).
 *  2. Create `ordery_test` if needed, apply the migrations, run the seed.
 *
 * The dev database (`ordery`) is never touched.
 */
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  DB_PACKAGE_DIR,
  databaseUrl,
  ensureDatabase,
  isServerReachable,
  startLocalPostgres,
  stopLocalPostgres,
  withDatabase,
} from '../scripts/pg-lib';
import { createPrismaClient } from '../src/client';
import { runSeed } from '../prisma/seed/index';

export const TEST_DATABASE = 'ordery_test';

/** Fixed reference time so the seeded data is identical on every run. */
export const SEED_NOW = new Date('2026-11-18T09:30:00.000Z');

export function testDatabaseUrl(): string {
  return withDatabase(databaseUrl(), TEST_DATABASE);
}

export default async function setup(): Promise<() => Promise<void>> {
  const url = testDatabaseUrl();
  let startedByUs = false;
  if (!(await isServerReachable(url))) {
    await startLocalPostgres({ url: databaseUrl() });
    startedByUs = true;
  }
  await ensureDatabase(url);

  const require = createRequire(import.meta.url);
  const prismaCli = require.resolve('prisma/build/index.js');
  const migrate = spawnSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
    cwd: DB_PACKAGE_DIR,
    env: { ...process.env, DATABASE_URL: url },
    encoding: 'utf8',
  });
  if (migrate.status !== 0) {
    throw new Error(`prisma migrate deploy failed:\n${migrate.stdout}\n${migrate.stderr}`);
  }

  const prisma = createPrismaClient({ url });
  try {
    await runSeed(prisma, { now: SEED_NOW });
  } finally {
    await prisma.$disconnect();
  }

  process.env.ORDERY_TEST_DATABASE_URL = url;

  return async () => {
    if (startedByUs) await stopLocalPostgres();
  };
}
