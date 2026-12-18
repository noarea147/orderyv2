// Runs a command with the repo's portable Visual C++ runtime on PATH (Windows machines without
// vcruntime140.dll cannot load native .node bindings such as jest-resolve's unrs-resolver).
// Usage: node scripts/with-vcruntime.mjs <bin> [...args]   (bin is resolved from node_modules/.bin)
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../..');
const vc = process.env.ORDERY_VCRUNTIME_DIR || path.join(repo, '.tools', 'vcruntime');
const env = { ...process.env };
if (process.platform === 'win32' && existsSync(vc)) {
  const key = Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'Path';
  env[key] = `${vc}${path.delimiter}${env[key] ?? ''}`;
}

const [bin, ...args] = process.argv.slice(2);
const require = createRequire(import.meta.url);
// Resolve <pkg>/package.json (always exported) and read its bin entry.
const pkgJson = require.resolve(`${bin}/package.json`);
const pkg = require(pkgJson);
const binPath = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin[bin];
const entry = path.join(path.dirname(pkgJson), binPath);
const child = spawn(process.execPath, [entry, ...args], { stdio: 'inherit', env });
child.on('exit', (code) => process.exit(code ?? 1));
