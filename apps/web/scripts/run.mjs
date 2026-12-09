#!/usr/bin/env node
/**
 * Runs a local binary (next, playwright, …) with the repo-root `.env` loaded.
 *
 *   node scripts/run.mjs next dev --port 3000
 *
 * Next.js only reads `.env*` files from the app folder, while this monorepo keeps a single `.env`
 * at the root. Variables already set in the environment win (CI, Docker, e2e overrides).
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';

const appDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const rootDir = join(appDir, '..', '..');
for (const file of [join(rootDir, '.env.local'), join(rootDir, '.env')]) {
  if (existsSync(file)) loadEnv({ path: file });
}

const [bin, ...args] = process.argv.slice(2);
if (!bin) {
  console.error('usage: node scripts/run.mjs <bin> [...args]');
  process.exit(2);
}

/** JS entry point of each supported binary (spawned with `node`, so no shell / .cmd shims). */
const ENTRY = {
  next: 'next/dist/bin/next',
  playwright: '@playwright/test/cli',
};

// The root `.env` carries NODE_ENV=development for the other tools. Next.js requires the value
// that matches its command (a development NODE_ENV breaks `next build` while prerendering /404).
if (bin === 'next') {
  const command = args[0];
  if (command === 'build' || command === 'start') process.env.NODE_ENV = 'production';
  else if (command === 'dev') process.env.NODE_ENV = 'development';
}

const require = createRequire(join(appDir, 'package.json'));
const entry = ENTRY[bin];
if (!entry) {
  console.error(`unknown binary "${bin}" (known: ${Object.keys(ENTRY).join(', ')})`);
  process.exit(2);
}

const child = spawn(process.execPath, [require.resolve(entry), ...args], {
  cwd: appDir,
  stdio: 'inherit',
  env: process.env,
});
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => child.kill(signal));
}
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
