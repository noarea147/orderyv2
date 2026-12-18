/**
 * Runs in every test worker before the test file is imported: points `@ordery/db` at the test
 * database and pins the environment the server code reads.
 */
import { inject } from 'vitest';

const env = process.env as Record<string, string | undefined>;
env.DATABASE_URL = inject('databaseUrl');
env.NODE_ENV = 'test';
env.NEXT_PUBLIC_APP_URL = 'http://localhost:3000';
env.BETTER_AUTH_URL = 'http://localhost:3000';
env.BETTER_AUTH_SECRET = 'test-secret-test-secret-test-secret-0123456789';
env.RATE_LIMIT_DRIVER = 'memory';
env.RATE_LIMIT_DISABLED = '';
env.PAYMENT_MOCK = 'true';
env.KONNECT_WEBHOOK_SECRET = 'test-konnect-webhook-secret';
env.EMAIL_DRIVER = 'console';
env.PUSH_DRIVER = 'console';
env.STORAGE_DRIVER = 'local';
env.ALLOW_TIME_MOCK = 'true';
env.GOOGLE_CLIENT_ID = '';
env.GOOGLE_CLIENT_SECRET = '';
delete env.TEST_NOW;
delete env.E2E;
