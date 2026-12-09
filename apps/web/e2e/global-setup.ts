import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

function pnpm(args: string[]): void {
  const result = spawnSync('pnpm', args, { cwd: repoRoot, stdio: 'inherit', shell: true, env: process.env });
  if (result.status !== 0) throw new Error(`pnpm ${args.join(' ')} failed with exit code ${result.status}`);
}

/**
 * Brings the database to the documented seed state before the suite: applies pending migrations,
 * then re-seeds (the seed truncates first). Set `E2E_SKIP_SEED=1` to keep the current data.
 */
export default function globalSetup(): void {
  if (process.env.E2E_SKIP_SEED === '1') return;
  pnpm(['--filter', '@tawla/db', 'db:migrate']);
  pnpm(['--filter', '@tawla/db', 'db:seed']);
}
