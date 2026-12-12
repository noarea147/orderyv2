/**
 * Brute-force limits of the Better Auth endpoints (`/api/v1/auth/*`), counted through the shared
 * `RateLimiter` (see `../rate-limit`): with `RATE_LIMIT_DRIVER=postgres` (or `upstash`) the budget
 * is one per client IP across every instance, where Better Auth's own limiter counts in the memory
 * of each instance. Same budgets as its `customRules` in `auth.ts`, which stay on as a second net.
 */
import { AUTH_BASE_PATH } from './auth';
import { ApiError, errorResponse } from '../errors';
import { clientIp, enforceRateLimit, type RateLimitRule } from '../rate-limit';

const SIGN_IN: RateLimitRule = { limit: 10, windowSec: 60 };
const OTP_SEND: RateLimitRule = { limit: 5, windowSec: 600 };
const OTP_CHECK: RateLimitRule = { limit: 10, windowSec: 600 };

/** Endpoints where a password, a one-time code or a reset token is tried or requested. */
export const AUTH_RATE_LIMITS: Record<string, RateLimitRule> = {
  '/sign-in/email': SIGN_IN,
  '/sign-up/email': SIGN_IN,
  '/sign-in/phone-number': SIGN_IN,
  '/request-password-reset': OTP_SEND,
  '/forget-password': OTP_SEND,
  '/reset-password': OTP_CHECK,
  '/phone-number/send-otp': OTP_SEND,
  '/phone-number/verify': OTP_CHECK,
  '/phone-number/request-password-reset': OTP_SEND,
  '/phone-number/forget-password': OTP_SEND,
  '/phone-number/reset-password': OTP_CHECK,
};

/**
 * Counts the request against the budget of its endpoint. Returns the 429 response to send when the
 * caller is over it, else null (also for endpoints without a budget and when limits are off).
 */
export async function authRateLimitResponse(request: Request, now: Date = new Date()): Promise<Response | null> {
  if (request.method.toUpperCase() !== 'POST') return null;
  const path = new URL(request.url).pathname;
  const endpoint = path.startsWith(AUTH_BASE_PATH) ? path.slice(AUTH_BASE_PATH.length).replace(/\/+$/, '') : '';
  const rule = AUTH_RATE_LIMITS[endpoint];
  if (!rule) return null;
  try {
    await enforceRateLimit({ ...rule, name: `auth:${endpoint}` }, `ip:${clientIp(request.headers)}`, now);
    return null;
  } catch (error) {
    if (error instanceof ApiError && error.code === 'RATE_LIMITED') return errorResponse(error);
    throw error;
  }
}
