/**
 * Proves the auth tables match what Better Auth's Prisma adapter expects (core schema + the
 * `admin`, `phoneNumber` and `bearer` plugins) and that seeded credentials can sign in.
 */
import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { admin, bearer, phoneNumber } from 'better-auth/plugins';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SEED_ADMIN, SEED_CUSTOMERS, SEED_PASSWORDS } from '../prisma/seed/constants';
import { createPrismaClient, type PrismaClient } from '../src/index';
import { testDatabaseUrl } from './global-setup';

let prisma: PrismaClient;

function createAuth(db: PrismaClient) {
  return betterAuth({
    baseURL: 'http://localhost:3000',
    secret: 'test-secret-test-secret-test-secret-0123456789',
    database: prismaAdapter(db, { provider: 'postgresql' }),
    emailAndPassword: { enabled: true },
    user: {
      additionalFields: {
        locale: { type: 'string', required: false, defaultValue: 'fr' },
      },
    },
    plugins: [
      admin({ defaultRole: 'customer', adminRoles: ['admin'] }),
      phoneNumber({ sendOTP: () => undefined }),
      bearer(),
    ],
  });
}

const TEST_EMAIL = 'better-auth-check@ordery.local';

beforeAll(async () => {
  prisma = createPrismaClient({ url: testDatabaseUrl() });
  await prisma.user.deleteMany({ where: { email: TEST_EMAIL } });
});
afterAll(async () => {
  await prisma.user.deleteMany({ where: { email: TEST_EMAIL } });
  await prisma.session.deleteMany({
    where: { userId: { in: [SEED_ADMIN.id, SEED_CUSTOMERS[0].id] } },
  });
  await prisma.$disconnect();
});

describe('Better Auth on the Ordery schema', () => {
  it('signs in the seeded admin and customer with email + password', async () => {
    const auth = createAuth(prisma);
    const adminLogin = await auth.api.signInEmail({
      body: { email: SEED_ADMIN.email, password: SEED_PASSWORDS.admin },
    });
    expect(adminLogin.token).toBeTruthy();
    expect(adminLogin.user.id).toBe(SEED_ADMIN.id);

    const session = await prisma.session.findFirstOrThrow({ where: { userId: SEED_ADMIN.id } });
    expect(session.token).toBeTruthy();
    expect(session.expiresAt.getTime()).toBeGreaterThan(Date.now());

    const customerLogin = await auth.api.signInEmail({
      body: { email: SEED_CUSTOMERS[0].email, password: SEED_PASSWORDS.customer },
    });
    expect(customerLogin.user.email).toBe(SEED_CUSTOMERS[0].email);

    await expect(
      auth.api.signInEmail({ body: { email: SEED_ADMIN.email, password: 'not-the-password' } }),
    ).rejects.toThrow();
  });

  it('signs up a new user with the default role and locale', async () => {
    const auth = createAuth(prisma);
    const res = await auth.api.signUpEmail({
      body: { email: TEST_EMAIL, password: 'Sup3rSecret!pw', name: 'Better Auth Check' },
    });
    expect(res.user.email).toBe(TEST_EMAIL);

    const user = await prisma.user.findUniqueOrThrow({
      where: { email: TEST_EMAIL },
      include: { accounts: true },
    });
    expect(user.role).toBe('customer');
    expect(user.locale).toBe('fr');
    expect(user.banned).toBe(false);
    expect(user.accounts).toHaveLength(1);
    expect(user.accounts[0]?.providerId).toBe('credential');
    expect(user.accounts[0]?.password).toContain(':');
  });
});
