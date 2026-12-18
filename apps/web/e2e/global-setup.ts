import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureDatabase } from '../../../packages/db/scripts/pg-lib';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

function pnpm(args: string[]): void {
  const result = spawnSync('pnpm', args, { cwd: repoRoot, stdio: 'inherit', shell: true, env: process.env });
  if (result.status !== 0) throw new Error(`pnpm ${args.join(' ')} failed with exit code ${result.status}`);
}

/**
 * Brings the database to the documented seed state before the suite: applies pending migrations
 * (creating the database when missing), then re-seeds (the seed truncates first). The database is
 * `DATABASE_URL` as set by playwright.config.ts (`E2E_DATABASE_URL`, default `ordery_e2e`).
 * Set `E2E_SKIP_SEED=1` to keep the current data.
 */
export default async function globalSetup(): Promise<void> {
  if (process.env.E2E_SKIP_SEED === '1') return;
  const database = process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL).pathname.slice(1) : '(.env)';
  console.info(`[e2e] migrating and seeding database ${database}`);
  await ensureDatabase(process.env.DATABASE_URL);
  pnpm(['--filter', '@ordery/db', 'db:migrate']);
  pnpm(['--filter', '@ordery/db', 'db:seed']);
}
