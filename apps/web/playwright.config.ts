import { defineConfig, devices } from '@playwright/test';

/**
 * Overridable by env (several suites can run side by side, each on its own database and port):
 * - `E2E_PORT` (or `PORT`): port of the web server started for the suite (default 3000);
 * - `E2E_DATABASE_URL`: database the suite migrates, seeds and serves (default `ordery_e2e` on the
 *   local server). Not `DATABASE_URL`: `scripts/run.mjs` always loads the dev one from the root `.env`;
 * - `NEXT_DIST_DIR`: Next.js build folder (default `.next-e2e`, so the dev server's `.next` is untouched);
 * - `E2E_SERVER`: `build` (default — `next build` then `next start`: stable, no on-demand compiling)
 *   or `dev` (`next dev`: no build step, slower first page loads). `E2E_SKIP_BUILD=1` reuses the
 *   last build of `NEXT_DIST_DIR` (iterating on specs only);
 * - `TEST_NOW`: freezes the server clock (ISO); specs can also mock it per request with the
 *   `x-test-now` / `x-ordery-now` header or the `ordery_now` cookie (honoured because `E2E=1`).
 */
const PORT = Number(process.env.E2E_PORT ?? process.env.PORT ?? 3000);
const BASE_URL = process.env.E2E_BASE_URL ?? `http://localhost:${PORT}`;
const DATABASE_URL =
  process.env.E2E_DATABASE_URL ?? 'postgresql://ordery:ordery@localhost:5432/ordery_e2e?schema=public';
const DIST_DIR = process.env.NEXT_DIST_DIR ?? '.next-e2e';
const SERVER_MODE = process.env.E2E_SERVER === 'dev' ? 'dev' : 'build';

// The global setup (migrate + seed) and the specs' direct DB helpers read these.
process.env.DATABASE_URL = DATABASE_URL;
process.env.E2E_BASE_URL = BASE_URL;

const serverCommand =
  SERVER_MODE === 'dev'
    ? `node scripts/run.mjs next dev --port ${PORT}`
    : [
        process.env.E2E_SKIP_BUILD === '1' ? null : 'node scripts/run.mjs next build',
        `node scripts/run.mjs next start --port ${PORT}`,
      ]
        .filter(Boolean)
        .join(' && ');

/**
 * Web e2e suite. `pnpm --filter @ordery/web e2e` (first time: `e2e:install` to download Chromium).
 * The global setup migrates and re-seeds the e2e database, so every run starts from the documented
 * seed data; PostgreSQL must be running (`pnpm db:local` or docker compose).
 * `E2E=1` turns on the dev tools (`/dev/*`) and the mockable clock (`x-ordery-now`).
 */
export default defineConfig({
  testDir: './e2e',
  // Separate artifact folders when several suites run at once (`E2E_OUTPUT_DIR`).
  outputDir: process.env.E2E_OUTPUT_DIR ?? 'test-results',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: BASE_URL,
    locale: 'fr-FR',
    timezoneId: 'Africa/Tunis',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: serverCommand,
    // Readiness without the database: Playwright starts the server BEFORE the global setup, which creates
    // the e2e database (migrate) on a fresh machine, so `/api/health` (503 until the DB exists) would deadlock.
    url: `${BASE_URL}/robots.txt`,
    reuseExistingServer: !process.env.CI,
    timeout: SERVER_MODE === 'dev' ? 180_000 : 900_000,
    stdout: 'ignore',
    stderr: 'pipe',
    env: {
      E2E: '1',
      PAYMENT_MOCK: 'true',
      RATE_LIMIT_DISABLED: '1',
      NEXT_TELEMETRY_DISABLED: '1',
      DATABASE_URL,
      NEXT_DIST_DIR: DIST_DIR,
      // Auth / CSRF origin checks and absolute links must match the port the suite uses.
      NEXT_PUBLIC_APP_URL: BASE_URL,
      BETTER_AUTH_URL: BASE_URL,
      ...(process.env.TEST_NOW ? { TEST_NOW: process.env.TEST_NOW } : {}),
    },
  },
});
