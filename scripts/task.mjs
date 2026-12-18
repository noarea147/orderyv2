#!/usr/bin/env node
/**
 * Runs a workspace task through Turborepo, with a plain-pnpm fallback.
 *
 *   node scripts/task.mjs <task> [...extra turbo args]
 *
 * Turborepo ships a native binary. On Windows machines without the Microsoft Visual C++
 * runtime (vcruntime140.dll) it cannot start (exit code 0xC0000135). In that case — or when
 * ORDERY_NO_TURBO=1 — the same task runs with `pnpm -r`, which respects the dependency order
 * of the workspace (no caching, but identical results).
 */
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [task, ...rest] = process.argv.slice(2);
if (!task) {
  console.error('usage: node scripts/task.mjs <task> [...args]');
  process.exit(2);
}

/** Exit codes that mean "the turbo binary could not be loaded", not "the task failed". */
const LOADER_FAILURES = new Set([
  0xc0000135, // STATUS_DLL_NOT_FOUND
  0xc000007b, // STATUS_INVALID_IMAGE_FORMAT
  0xc0000139, // STATUS_ENTRYPOINT_NOT_FOUND
  126,
  127,
]);

function turboBin() {
  try {
    const require = createRequire(join(root, 'package.json'));
    return require.resolve('turbo/bin/turbo');
  } catch {
    return null;
  }
}

function turboWorks(bin) {
  const probe = spawnSync(process.execPath, [bin, '--version'], { cwd: root, stdio: 'ignore' });
  if (probe.error) return false;
  const code = probe.status === null ? 1 : probe.status >>> 0;
  return code === 0 && !LOADER_FAILURES.has(code);
}

function run(command, args) {
  const res = spawnSync(command, args, {
    cwd: root,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (res.error) {
    console.error(res.error.message);
    return 1;
  }
  return res.status ?? 1;
}

const bin = process.env.ORDERY_NO_TURBO === '1' ? null : turboBin();
if (bin && turboWorks(bin)) {
  const res = spawnSync(process.execPath, [bin, 'run', task, ...rest], {
    cwd: root,
    stdio: 'inherit',
  });
  process.exit(res.status ?? 1);
}

if (process.env.ORDERY_NO_TURBO !== '1') {
  console.warn(
    `[ordery] turbo is not usable on this machine (missing native runtime?) — running "${task}" with pnpm -r instead.`,
  );
}
const persistent = task === 'dev';
const pnpmArgs = persistent
  ? ['-r', '--parallel', '--if-present', 'run', task]
  : ['-r', '--workspace-concurrency=1', '--if-present', 'run', task];
process.exit(run('pnpm', pnpmArgs));
