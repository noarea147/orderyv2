/**
 * Vitest global setup: an isolated, freshly seeded `ordery_web_test` database on the PostgreSQL of
 * `DATABASE_URL` (the embedded server is started — and stopped afterwards — when none answers).
 * The dev database and the `ordery_test` database of `@ordery/db` are never touched.
 */
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import type { GlobalSetupContext } from 'vitest/node';
import { runSeed } from '@ordery/db/seed';
import {
  DB_PACKAGE_DIR,
  databaseUrl,
  ensureDatabase,
  isServerReachable,
  loadRootEnv,
  startLocalPostgres,
  stopLocalPostgres,
  withDatabase,
} from '../../../packages/db/scripts/pg-lib';
import { createPrismaClient } from '../../../packages/db/src/client';

/** Override with `WEB_TEST_DATABASE` so concurrent runs (several agents / CI jobs) do not share a database. */
export const TEST_DATABASE = process.env.WEB_TEST_DATABASE || 'ordery_web_test';
/** Fixed reference time so the seeded data is identical on every run. */
export const SEED_NOW = new Date('2026-11-18T09:30:00.000Z');

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

export default async function setup({ provide }: GlobalSetupContext): Promise<() => Promise<void>> {
  loadRootEnv();
  const url = withDatabase(databaseUrl(), TEST_DATABASE);
  let startedByUs = false;
  if (!(await isServerReachable(url))) {
    await startLocalPostgres({ url: databaseUrl() });
    startedByUs = true;
  }
  await ensureDatabase(url);

  const require = createRequire(`${DB_PACKAGE_DIR}/package.json`);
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

  provide('databaseUrl', url);

  return async () => {
    if (startedByUs) await stopLocalPostgres();
  };
}
