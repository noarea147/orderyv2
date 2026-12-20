/**
 * Better Auth instance (email + password, optional Google OAuth, phone OTP, bearer tokens for the
 * mobile app, admin plugin for the role / ban fields only: its endpoints are off, see
 * `ADMIN_PLUGIN_PATHS`). Mounted at `/api/v1/auth/*`.
 *
 * Cookies on web (`ordery.session_token`), `Authorization: Bearer <token>` on mobile: the token is
 * returned in the `set-auth-token` response header of every sign-in.
 */
import { phoneEmail } from '@/server/auth/phone-email';
import { prisma } from '@ordery/db';
import { APP_NAME, createTranslator, formatTunisianPhone, phoneSchema, toLocale } from '@ordery/shared';
import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { nextCookies } from 'better-auth/next-js';
import { admin, bearer, phoneNumber } from 'better-auth/plugins';
import { sendEmail } from '../email';
import { renderEmail } from '../email/template';
import { env } from '../env';
import { logger } from '../logger';
import { CLIENT_IP_FORWARD_HEADER } from '../rate-limit';
import { recordDevOtp } from './dev-otp';

export const AUTH_BASE_PATH = '/api/v1/auth';
export const AUTH_COOKIE_PREFIX = 'ordery';
/** Page that receives `?token=` (or `?error=INVALID_TOKEN`) from the emailed link. */
export const RESET_PASSWORD_PATH = '/reset-password';

/** Dev OTP provider: the code is logged (and kept for `/dev/mailbox`), no SMS is sent. */
async function sendOtp(phone: string, code: string, purpose: 'verify' | 'reset'): Promise<void> {
  recordDevOtp(phone, code, purpose);
  if (env.otpDriver !== 'console') {
    logger.warn({ driver: env.otpDriver }, 'unknown OTP_DRIVER: falling back to the console provider');
  }
  // Intentionally visible in the server console: this is the dev "SMS".
  console.info(`[otp] ${formatTunisianPhone(phone)} → ${code} (${purpose})`);
}

const adminPlugin = admin({ defaultRole: 'customer', adminRoles: ['admin'] });

/**
 * Every HTTP endpoint of the admin plugin, switched off. Roles, bans, deletions and the owner view
 * go through `/api/v1/admin/*`, which audits them, anonymizes reviews and keeps impersonation
 * read-only; the plugin's `/admin/impersonate-user` would hand out a full owner session.
 * Derived from the plugin, so an endpoint added by an upgrade is disabled too.
 */
export const ADMIN_PLUGIN_PATHS: string[] = Object.values(adminPlugin.endpoints)
  .map((endpoint) => (endpoint as { path?: string }).path)
  .filter((path): path is string => typeof path === 'string');

async function sendConfirmation(user: { email: string; locale?: string | null }, url: string) {
  const locale = toLocale(user.locale ?? undefined);
  const t = createTranslator(locale);
  const subject = t('accountSettings.verify');
  const link = new URL(url);
  link.searchParams.set('callbackURL', '/account');
  await sendEmail({
    to: user.email, subject,
    ...renderEmail({ locale, title: subject, body: [t('accountSettings.body')],
      cta: { label: subject, url: link.href }, footer: APP_NAME }),
  });
}

function createAuth() {
  return betterAuth({
    disabledPaths: ADMIN_PLUGIN_PATHS,
    appName: APP_NAME,
    baseURL: env.authUrl,
    basePath: AUTH_BASE_PATH,
    secret: env.authSecret,
    database: prismaAdapter(prisma, { provider: 'postgresql' }),
    trustedOrigins: [env.appUrl, ...env.trustedOrigins, 'ordery://', 'exp://'],
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      autoSignIn: true,
      // Whoever knew the old password is signed out everywhere.
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        const locale = toLocale((user as { locale?: string }).locale);
        const t = createTranslator(locale);
        const subject = t('emails.resetPasswordSubject', { app: APP_NAME });
        // Always our own reset page, whatever `redirectTo` the request asked for: the link carries the token.
        const link = new URL(url);
        link.searchParams.set('callbackURL', RESET_PASSWORD_PATH);
        await sendEmail({
          to: user.email,
          subject,
          ...renderEmail({
            locale,
            title: subject,
            body: [t('emails.greeting', { name: user.name }), t('emails.resetPasswordBody')],
            cta: { label: t('emails.resetPasswordCta'), url: link.href },
            footer: t('emails.resetPasswordIgnore'),
          }),
        });
      },
    },
    emailVerification: {
      sendOnSignUp: false,
      sendVerificationEmail: async ({ user, url }) => sendConfirmation(user, url),
    },
    socialProviders: env.googleEnabled
      ? {
          google: {
            clientId: [env.googleClientId, env.googleAndroidClientId].filter(Boolean),
            clientSecret: env.googleClientSecret,
          },
        }
      : {},
    account: {
      accountLinking: { enabled: true, trustedProviders: ['google'] },
    },
    user: {
      changeEmail: {
        enabled: true,
        updateEmailWithoutVerification: false,
        sendChangeEmailConfirmation: async ({ user, url }) => sendConfirmation(user, url),
      },
      additionalFields: {
        contactPhone: {
          type: 'string',
          required: false,
          validator: { input: phoneSchema.nullable() },
        },
        locale: { type: 'string', required: false, defaultValue: 'fr' },
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
    },
    advanced: {
      cookiePrefix: AUTH_COOKIE_PREFIX,
      useSecureCookies: env.authUrl.startsWith('https://'),
      // The auth route handler overwrites this header with `clientIp()` (trusted proxy hops /
      // CLIENT_IP_HEADER), so a client-sent X-Forwarded-For cannot dodge the limits below.
      ipAddress: { ipAddressHeaders: [CLIENT_IP_FORWARD_HEADER] },
    },
    rateLimit: {
      // Better Auth's own limiter, in production. It counts in the memory of each instance, so the
      // budgets that matter against guessing (sign-in, OTP, reset) are also enforced through the
      // shared limiter in `./rate-limit.ts`, before the request gets here.
      enabled: env.isProduction && !env.isE2E && !env.rateLimitDisabled,
      window: 60,
      max: 60,
      customRules: {
        '/change-email': { window: 600, max: 5 },
        '/change-password': { window: 600, max: 5 },
        '/sign-in/email': { window: 60, max: 10 },
        '/sign-up/email': { window: 60, max: 10 },
        '/phone-number/send-otp': { window: 600, max: 5 },
        '/phone-number/verify': { window: 600, max: 10 },
      },
    },
    plugins: [
      adminPlugin,
      phoneNumber({
        otpLength: 6,
        expiresIn: 300,
        sendOTP: ({ phoneNumber: phone, code }) => sendOtp(phone, code, 'verify'),
        sendPasswordResetOTP: ({ phoneNumber: phone, code }) => sendOtp(phone, code, 'reset'),
        // Phone-only accounts: verified numbers that have no user yet get one.
        signUpOnVerification: {
          getTempEmail: phoneEmail,
          getTempName: (phone) => formatTunisianPhone(phone),
        },
      }),
      bearer(),
      // Must stay last: lets server actions / RSC helpers set cookies through next/headers.
      nextCookies(),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;

const globalForAuth = globalThis as typeof globalThis & { __orderyAuth?: Auth };

/** Process-wide instance (cached across hot reloads). */
export const auth: Auth = globalForAuth.__orderyAuth ?? createAuth();
if (!env.isProduction) globalForAuth.__orderyAuth = auth;

export type AuthSession = typeof auth.$Infer.Session;
export type SessionUser = AuthSession['user'];
