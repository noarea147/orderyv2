/**
 * Local PostgreSQL 16 without Docker, powered by the binaries of the `embedded-postgres` package.
 *
 * The cluster lives in `<repo>/.pgdata` (gitignored) and listens on the host/port of `DATABASE_URL`
 * (default `postgresql://ordery:ordery@localhost:5432/ordery`). It is driven with `initdb` / `pg_ctl`
 * directly so it can run either in the foreground (`pnpm db:local`) or detached
 * (`pnpm --filter @ordery/db db:local:start` / `db:local:stop`).
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';
import pg from 'pg';

const here = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(here, '..', '..', '..');
export const DB_PACKAGE_DIR = resolve(here, '..');
export const DEFAULT_DATABASE_URL = 'postgresql://ordery:ordery@localhost:5432/ordery?schema=public';

/** Loads the root `.env` (existing environment variables win). */
export function loadRootEnv(): void {
  const file = join(REPO_ROOT, '.env');
  if (existsSync(file)) loadEnv({ path: file });
}

export interface PgTarget {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

export function parseDatabaseUrl(url: string = databaseUrl()): PgTarget {
  const u = new URL(url);
  return {
    host: u.hostname || 'localhost',
    port: u.port ? Number(u.port) : 5432,
    user: decodeURIComponent(u.username || 'ordery'),
    password: decodeURIComponent(u.password || 'ordery'),
    database: decodeURIComponent(u.pathname.replace(/^\//, '') || 'ordery'),
  };
}

export function databaseUrl(): string {
  loadRootEnv();
  return process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL;
}

/** Same server and credentials as `url`, another database. */
export function withDatabase(url: string, database: string): string {
  const u = new URL(url);
  u.pathname = `/${database}`;
  return u.toString();
}

export function dataDir(): string {
  return process.env.ORDERY_PGDATA ? resolve(process.env.ORDERY_PGDATA) : join(REPO_ROOT, '.pgdata');
}

const logFile = (): string => join(dataDir(), 'server.log');

// ── Binaries ─────────────────────────────────────────────────────────────────

interface PgBinaries {
  postgres: string;
  initdb: string;
  pg_ctl: string;
}

async function loadBinaries(): Promise<PgBinaries> {
  const platform = os.platform() === 'win32' ? 'windows' : os.platform();
  const name = `@embedded-postgres/${platform}-${os.arch()}`;
  try {
    return (await import(name)) as PgBinaries;
  } catch (cause) {
    throw new Error(
      `No embedded PostgreSQL binaries for this platform (${name}). ` +
        'Use `docker compose up -d` instead, or install PostgreSQL 16 yourself.',
      { cause },
    );
  }
}

/** Windows exit code when a DLL (here: the Visual C++ runtime) cannot be loaded. */
const STATUS_DLL_NOT_FOUND = 0xc0000135;

/**
 * The Windows PostgreSQL binaries need the Microsoft Visual C++ runtime (vcruntime140.dll,
 * vcruntime140_1.dll, msvcp140.dll). When it is not installed system-wide, the DLLs can be dropped
 * in `<repo>/.tools/vcruntime` (or any folder named by `ORDERY_VCRUNTIME_DIR`): we put that folder
 * on PATH for the child processes.
 */
function prepareWindowsRuntime(): void {
  if (os.platform() !== 'win32') return;
  const candidates = [process.env.ORDERY_VCRUNTIME_DIR, join(REPO_ROOT, '.tools', 'vcruntime')];
  for (const dir of candidates) {
    if (dir && existsSync(join(dir, 'vcruntime140.dll'))) {
      const current = process.env.Path ?? process.env.PATH ?? '';
      if (!current.split(delimiter).includes(dir)) {
        const next = `${dir}${delimiter}${current}`;
        process.env.Path = next;
        process.env.PATH = next;
      }
      return;
    }
  }
}

function run(bin: string, args: string[], input?: string): { code: number; out: string } {
  const res = spawnSync(bin, args, { encoding: 'utf8', input, windowsHide: true });
  if (res.error) throw res.error;
  const code = res.status === null ? 1 : res.status >>> 0;
  return { code, out: `${res.stdout ?? ''}${res.stderr ?? ''}`.trim() };
}

async function binaries(): Promise<PgBinaries> {
  prepareWindowsRuntime();
  const bins = await loadBinaries();
  const probe = run(bins.postgres, ['--version']);
  if (probe.code === STATUS_DLL_NOT_FOUND) {
    throw new Error(
      'PostgreSQL could not start: the Microsoft Visual C++ runtime is missing.\n' +
        'Install "Microsoft Visual C++ Redistributable 2015-2022 (x64)", or copy vcruntime140.dll, ' +
        'vcruntime140_1.dll and msvcp140.dll (x64) into <repo>/.tools/vcruntime ' +
        '(or point ORDERY_VCRUNTIME_DIR at a folder that has them).',
    );
  }
  if (probe.code !== 0) throw new Error(`postgres --version failed (${probe.code}): ${probe.out}`);
  return bins;
}

// ── Connectivity ─────────────────────────────────────────────────────────────

async function tryConnect(target: PgTarget, database: string): Promise<pg.Client | null> {
  const client = new pg.Client({
    host: target.host,
    port: target.port,
    user: target.user,
    password: target.password,
    database,
    connectionTimeoutMillis: 2500,
  });
  // A dropped connection must not crash the process with an unhandled 'error' event.
  client.on('error', () => undefined);
  try {
    await client.connect();
    return client;
  } catch {
    await client.end().catch(() => undefined);
    return null;
  }
}

/** True when a PostgreSQL server accepts our credentials on the target host/port. */
export async function isServerReachable(url: string = databaseUrl()): Promise<boolean> {
  const client = await tryConnect(parseDatabaseUrl(url), 'postgres');
  if (!client) return false;
  await client.end();
  return true;
}

/** Creates the database of `url` when it does not exist yet. Returns true when it was created. */
export async function ensureDatabase(url: string = databaseUrl()): Promise<boolean> {
  const target = parseDatabaseUrl(url);
  const client = await tryConnect(target, 'postgres');
  if (!client) throw new Error(`Cannot connect to PostgreSQL at ${target.host}:${target.port}`);
  try {
    const found = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [
      target.database,
    ]);
    if (found.rowCount) return false;
    await client.query(`CREATE DATABASE "${target.database.replace(/"/g, '""')}"`);
    return true;
  } finally {
    await client.end();
  }
}

export async function dropDatabase(url: string): Promise<void> {
  const target = parseDatabaseUrl(url);
  const client = await tryConnect(target, 'postgres');
  if (!client) throw new Error(`Cannot connect to PostgreSQL at ${target.host}:${target.port}`);
  try {
    await client.query(
      `DROP DATABASE IF EXISTS "${target.database.replace(/"/g, '""')}" WITH (FORCE)`,
    );
  } finally {
    await client.end();
  }
}

// ── Cluster lifecycle ────────────────────────────────────────────────────────

const isInitialised = (): boolean => existsSync(join(dataDir(), 'PG_VERSION'));

function initCluster(bins: PgBinaries, target: PgTarget): void {
  const dir = dataDir();
  mkdirSync(dir, { recursive: true });
  const pwFile = join(os.tmpdir(), `ordery-pg-${process.pid}.pw`);
  writeFileSync(pwFile, `${target.password}\n`, { mode: 0o600 });
  try {
    const res = run(bins.initdb, [
      '-D',
      dir,
      '-U',
      target.user,
      `--pwfile=${pwFile}`,
      '--auth=scram-sha-256',
      '--encoding=UTF8',
      // Deterministic collation on every OS; text search uses normalized columns, not the locale.
      '--locale=C',
    ]);
    if (res.code !== 0) throw new Error(`initdb failed (${res.code}):\n${res.out}`);
  } finally {
    rmSync(pwFile, { force: true });
  }
}

/** Reads the postmaster pid when the cluster of our data directory is running. */
function runningPid(bins: PgBinaries): number | null {
  if (!isInitialised()) return null;
  const res = run(bins.pg_ctl, ['status', '-D', dataDir()]);
  if (res.code !== 0) return null;
  const pidFile = join(dataDir(), 'postmaster.pid');
  if (!existsSync(pidFile)) return null;
  const pid = Number(readFileSync(pidFile, 'utf8').split(/\r?\n/)[0]);
  return Number.isInteger(pid) && pid > 0 ? pid : null;
}

async function waitUntilReachable(url: string, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isServerReachable(url)) return true;
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

export type StartResult = 'already_running' | 'started';

/**
 * Makes sure a PostgreSQL server answers on the `DATABASE_URL` host/port and that the database
 * exists. Starts the embedded cluster (detached) when nothing is listening. Idempotent.
 */
export async function startLocalPostgres(
  options: { url?: string; log?: (msg: string) => void } = {},
): Promise<StartResult> {
  const url = options.url ?? databaseUrl();
  const log = options.log ?? (() => undefined);
  const target = parseDatabaseUrl(url);

  if (await isServerReachable(url)) {
    await ensureDatabase(url);
    return 'already_running';
  }
  if (!['localhost', '127.0.0.1', '::1'].includes(target.host)) {
    throw new Error(
      `DATABASE_URL points at ${target.host}, which is not reachable. The embedded PostgreSQL ` +
        'only serves localhost.',
    );
  }

  const bins = await binaries();
  if (!isInitialised()) {
    log(`Initialising a new PostgreSQL cluster in ${dataDir()}`);
    initCluster(bins, target);
  }

  // `pg_ctl start` detaches the server; its own exit code is not reliable on Windows when our
  // stdio is piped, so we spawn it without waiting and poll the port instead.
  const child = spawn(
    bins.pg_ctl,
    [
      'start',
      '-D',
      dataDir(),
      '-l',
      logFile(),
      '-o',
      `-p ${target.port} -c listen_addresses=localhost -c timezone=UTC -c max_connections=100`,
    ],
    { stdio: 'ignore', detached: true, windowsHide: true },
  );
  child.on('error', () => undefined);
  child.unref();

  if (!(await waitUntilReachable(url, 45_000))) {
    const tail = existsSync(logFile())
      ? readFileSync(logFile(), 'utf8').split(/\r?\n/).slice(-15).join('\n')
      : '(no log)';
    throw new Error(
      `PostgreSQL did not come up on port ${target.port}. Is another server using the port with ` +
        `different credentials?\nLast log lines:\n${tail}`,
    );
  }
  await ensureDatabase(url);
  log(`PostgreSQL 16 is ready on ${target.host}:${target.port} (database "${target.database}")`);
  return 'started';
}

/** Stops the embedded cluster (no-op when it is not running). Returns true when it was stopped. */
export async function stopLocalPostgres(): Promise<boolean> {
  if (!isInitialised()) return false;
  const bins = await binaries();
  if (runningPid(bins) === null) return false;
  const res = run(bins.pg_ctl, ['stop', '-D', dataDir(), '-m', 'fast', '-w', '-t', '30']);
  if (res.code !== 0) throw new Error(`pg_ctl stop failed (${res.code}):\n${res.out}`);
  return true;
}

export async function localPostgresStatus(): Promise<{
  reachable: boolean;
  embeddedPid: number | null;
  dataDir: string;
  url: string;
}> {
  const url = databaseUrl();
  let embeddedPid: number | null = null;
  if (isInitialised()) {
    try {
      embeddedPid = runningPid(await binaries());
    } catch {
      embeddedPid = null;
    }
  }
  return { reachable: await isServerReachable(url), embeddedPid, dataDir: dataDir(), url };
}

/** Hides the password of a connection string for logs. */
export function redactUrl(url: string): string {
  try {
    const u = new URL(url);
    if (u.password) u.password = '***';
    return u.toString();
  } catch {
    return '(invalid url)';
  }
}
