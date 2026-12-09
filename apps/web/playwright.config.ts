import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT ?? 3000);
const BASE_URL = process.env.E2E_BASE_URL ?? `http://localhost:${PORT}`;

/**
 * Web e2e suite. `pnpm --filter @tawla/web e2e` (first time: `e2e:install` to download Chromium).
 * The global setup re-seeds the database (`DATABASE_URL` of the root `.env`), so every run starts
 * from the documented seed data; PostgreSQL must be running (`pnpm db:local` or docker compose).
 * `E2E=1` turns on the dev tools (`/dev/*`) and the mockable clock (`x-tawla-now`).
 */
export default defineConfig({
  testDir: './e2e',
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
    command: `node scripts/run.mjs next dev --port ${PORT}`,
    url: `${BASE_URL}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: { E2E: '1', PAYMENT_MOCK: 'true', RATE_LIMIT_DISABLED: '1', NEXT_TELEMETRY_DISABLED: '1' },
  },
});
