#!/usr/bin/env node
/**
 * Build command of the Vercel project (`apps/web/vercel.json`).
 *
 * Production deployments first apply the pending migrations and make sure the reference data
 * exists, then build. Preview deployments only build: they must not touch the schema of a database
 * they may share. SEED_DEMO_ON_BUILD=1 loads the demo data instead of the reference data (it erases
 * the database: one deploy only). Set DIRECT_DATABASE_URL when DATABASE_URL goes through a transaction pooler (Neon
 * "-pooler" host, Supabase port 6543): Prisma Migrate needs a session for its advisory lock.
 */
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function pnpm(args, env = process.env) {
  const result = spawnSync('pnpm', args, {
    cwd: root,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env,
  });
  if (result.error) console.error(result.error.message);
  if (result.status !== 0) process.exit(result.status ?? 1);
}

/** The value when it is a PostgreSQL URL; masked or placeholder values are ignored. */
function postgresUrl(value) {
  return value && /^postgres(ql)?:\/\//.test(value) ? value : undefined;
}

if (process.env.VERCEL_ENV === 'production') {
  const env = {
    ...process.env,
    // Neon's Vercel integration names its direct connection DATABASE_URL_UNPOOLED.
    DATABASE_URL:
      postgresUrl(process.env.DIRECT_DATABASE_URL) ||
      process.env.DATABASE_URL_UNPOOLED ||
      process.env.DATABASE_URL,
  };
  pnpm(['--filter', '@ordery/db', 'db:migrate'], env);
  if (process.env.SEED_DEMO_ON_BUILD === '1') {
    // One-off demo data for a showcase deployment. It ERASES the database: set the variable for
    // one deploy only, then remove it.
    console.log('SEED_DEMO_ON_BUILD=1: loading the demo data (erases the database)');
    pnpm(['--filter', '@ordery/db', 'db:seed'], { ...env, SEED_ALLOW_PRODUCTION: '1' });
  } else {
    pnpm(['--filter', '@ordery/db', 'db:bootstrap'], env);
  }
}
pnpm(['--filter', '@ordery/web', 'build']);
