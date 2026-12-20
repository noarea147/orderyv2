/**
 * Typed, lazy access to environment variables (read at call time so tests can change them).
 * The single `.env` lives at the repo root; see `.env.example` for every variable.
 */
function str(name: string, fallback = ''): string {
  const value = process.env[name];
  return value === undefined || value === '' ? fallback : value;
}

function bool(name: string, fallback: boolean): boolean {
  const value = process.env[name];
  if (value === undefined || value === '') return fallback;
  return value === 'true' || value === '1';
}

/** Development-only fallback of `BETTER_AUTH_SECRET` (rejected in production at start-up). */
export const DEV_AUTH_SECRET = 'dev-only-secret-change-me-0123456789abcdef';

function trimSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

export const env = {
  get isProduction(): boolean {
    return process.env.NODE_ENV === 'production';
  },
  /** Set by the Playwright web server: enables dev-only helpers on a production build. */
  get isE2E(): boolean {
    return process.env.E2E === '1';
  },
  /** Dev tools (`/dev/mailbox`, `/dev/konnect/*`, time mocking) are available. */
  get devToolsEnabled(): boolean {
    return process.env.NODE_ENV !== 'production' || process.env.E2E === '1';
  },
  /** Public base URL of the web app, without a trailing slash. */
  get appUrl(): string {
    return trimSlash(str('NEXT_PUBLIC_APP_URL', 'http://localhost:3000'));
  },
  get authUrl(): string {
    return trimSlash(str('BETTER_AUTH_URL', this.appUrl));
  },
  get authSecret(): string {
    return str('BETTER_AUTH_SECRET', DEV_AUTH_SECRET);
  },
  get googleClientId(): string {
    return str('GOOGLE_CLIENT_ID');
  },
  get googleAndroidClientId(): string {
    return str('GOOGLE_ANDROID_CLIENT_ID');
  },
  get googleClientSecret(): string {
    return str('GOOGLE_CLIENT_SECRET');
  },
  get googleEnabled(): boolean {
    return Boolean(this.googleClientId && this.googleClientSecret);
  },
  /** Extra origins allowed to call the API with cookies (comma separated). */
  get trustedOrigins(): string[] {
    return str('TRUSTED_ORIGINS')
      .split(',')
      .map((s) => trimSlash(s.trim()))
      .filter(Boolean);
  },
  get logLevel(): string {
    return str('LOG_LEVEL', 'info');
  },
  get storageDriver(): 'local' | 's3' | 'blob' {
    const value = str('STORAGE_DRIVER', 'local');
    return value === 's3' || value === 'blob' ? value : 'local';
  },
  get blob() {
    return {
      token: str('BLOB_READ_WRITE_TOKEN'),
      publicUrl: trimSlash(str('BLOB_PUBLIC_URL')),
    };
  },
  get storageLocalDir(): string {
    return str('STORAGE_LOCAL_DIR', './storage');
  },
  get s3() {
    return {
      endpoint: str('S3_ENDPOINT'),
      region: str('S3_REGION', 'auto'),
      bucket: str('S3_BUCKET', 'ordery'),
      accessKeyId: str('S3_ACCESS_KEY_ID'),
      secretAccessKey: str('S3_SECRET_ACCESS_KEY'),
      forcePathStyle: bool('S3_FORCE_PATH_STYLE', true),
      publicUrl: trimSlash(str('S3_PUBLIC_URL')),
    };
  },
  /**
   * Simulated Konnect (local hosted page + HMAC-signed webhook). Only where dev tools exist: a
   * production deploy never accepts mock payments, whatever `PAYMENT_MOCK` says (and
   * `assertProductionConfig` refuses to start with `PAYMENT_MOCK=true`).
   */
  get paymentMock(): boolean {
    return this.devToolsEnabled && bool('PAYMENT_MOCK', true);
  },
  get konnect() {
    return {
      apiUrl: trimSlash(str('KONNECT_API_URL', 'https://api.sandbox.konnect.network/api/v2')),
      apiKey: str('KONNECT_API_KEY'),
      walletId: str('KONNECT_WALLET_ID'),
      webhookSecret: str('KONNECT_WEBHOOK_SECRET', 'dev-konnect-webhook-secret'),
    };
  },
  get emailDriver(): 'console' | 'smtp' | 'resend' {
    const value = str('EMAIL_DRIVER', 'console');
    return value === 'smtp' || value === 'resend' ? value : 'console';
  },
  get emailFrom(): string {
    return str('EMAIL_FROM', 'Ordery <no-reply@ordery.local>');
  },
  get resendApiKey(): string {
    return str('RESEND_API_KEY');
  },
  get smtp() {
    return {
      host: str('SMTP_HOST', 'localhost'),
      port: Number(str('SMTP_PORT', '1025')) || 1025,
      user: str('SMTP_USER'),
      password: str('SMTP_PASSWORD'),
      secure: bool('SMTP_SECURE', false),
    };
  },
  get pushDriver(): 'console' | 'expo' {
    return str('PUSH_DRIVER', 'console') === 'expo' ? 'expo' : 'console';
  },
  get expoAccessToken(): string {
    return str('EXPO_ACCESS_TOKEN');
  },
  get rateLimitDriver(): 'memory' | 'postgres' | 'upstash' {
    const value = str('RATE_LIMIT_DRIVER', 'memory');
    return value === 'postgres' || value === 'upstash' ? value : 'memory';
  },
  /** `RATE_LIMIT_DISABLED=1` turns every limit off (load tests, e2e). */
  get rateLimitDisabled(): boolean {
    return bool('RATE_LIMIT_DISABLED', false);
  },
  get upstash() {
    return {
      url: trimSlash(str('UPSTASH_REDIS_REST_URL')),
      token: str('UPSTASH_REDIS_REST_TOKEN'),
    };
  },
  get otpDriver(): string {
    return str('OTP_DRIVER', 'console');
  },
  /**
   * Header that carries the real client IP and is set (overwritten) by your edge: `fly-client-ip`,
   * `cf-connecting-ip`, `x-real-ip` from your own nginx… When set, it is the only source used.
   */
  get clientIpHeader(): string {
    return str('CLIENT_IP_HEADER').trim().toLowerCase();
  },
  /**
   * Without `CLIENT_IP_HEADER`: how many proxies of ours append to `X-Forwarded-For`. The client IP
   * is the n-th entry from the right (everything left of it is client-controlled). Default 1.
   */
  get trustedProxyHops(): number {
    const value = Number.parseInt(str('TRUSTED_PROXY_HOPS', '1'), 10);
    return Number.isFinite(value) && value >= 0 ? value : 1;
  },
  /**
   * Run the daily jobs from a timer inside the web process (`pnpm dev`, single VPS). Default on
   * with `next dev` only; on Vercel use `vercel.json` crons, elsewhere crontab or `IN_PROCESS_CRON=1`.
   */
  get inProcessCron(): boolean {
    // Never by default under e2e: specs control time and expiry themselves.
    return bool(
      'IN_PROCESS_CRON',
      process.env.NODE_ENV === 'development' && process.env.E2E !== '1',
    );
  },
  /** Who issues the platform invoices: name, then address / tax id lines, separated by `|`. */
  get invoiceIssuer(): string[] {
    return str('INVOICE_ISSUER')
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean);
  },
  get cronSecret(): string {
    return str('CRON_SECRET');
  },
  get anthropicApiKey(): string {
    return str('ANTHROPIC_API_KEY');
  },
  /** Time mocking (`x-ordery-now` header / `TEST_NOW`): never in production unless `E2E=1`. */
  get timeMockAllowed(): boolean {
    if (process.env.E2E === '1') return true;
    if (process.env.NODE_ENV === 'production') return false;
    return bool('ALLOW_TIME_MOCK', true);
  },
};

export type Env = typeof env;

function isLocalUrl(value: string): boolean {
  try {
    return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(value).hostname);
  } catch {
    return false;
  }
}

/** Built-in development fallbacks that must never reach production. */
const DEV_SECRETS = new Set([DEV_AUTH_SECRET, 'dev-konnect-webhook-secret', 'dev-cron-secret']);

/**
 * Configuration that makes a production deploy fail open. Empty outside production and for the
 * e2e build (`E2E=1`), which runs `next start` with the dev helpers on purpose.
 */
export function productionConfigProblems(source: NodeJS.ProcessEnv = process.env): string[] {
  if (source.NODE_ENV !== 'production' || source.E2E === '1') return [];
  // A local production build (`pnpm --filter @ordery/web start`, smoke crawl) is not a deployment:
  // its public URL is explicitly localhost. Mock payments stay off there anyway (`paymentMock`).
  const appUrl = source.NEXT_PUBLIC_APP_URL;
  if (appUrl && isLocalUrl(appUrl)) return [];
  const problems: string[] = [];
  const authSecret = source.BETTER_AUTH_SECRET ?? '';
  if (authSecret.length < 32 || DEV_SECRETS.has(authSecret)) {
    problems.push('BETTER_AUTH_SECRET must be a random value of at least 32 characters');
  }
  if (source.PAYMENT_MOCK === 'true' || source.PAYMENT_MOCK === '1') {
    problems.push(
      'PAYMENT_MOCK must be off in production (mock payments settle without any money)',
    );
  }
  for (const name of ['KONNECT_WEBHOOK_SECRET', 'CRON_SECRET'] as const) {
    if (DEV_SECRETS.has(source[name] ?? ''))
      problems.push(`${name} must not use its development value`);
  }
  return problems;
}

/** Called at server start (`instrumentation.ts`): refuses to boot an unsafe production config. */
export function assertProductionConfig(source: NodeJS.ProcessEnv = process.env): void {
  const problems = productionConfigProblems(source);
  if (problems.length > 0) {
    throw new Error(`Unsafe production configuration:\n- ${problems.join('\n- ')}`);
  }
}
