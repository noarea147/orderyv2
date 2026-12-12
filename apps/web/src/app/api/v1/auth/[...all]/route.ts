import { toNextJsHandler } from 'better-auth/next-js';
import { auth } from '@/server/auth/auth';
import { authRateLimitResponse } from '@/server/auth/rate-limit';
import { env } from '@/server/env';
import { withTrustedClientIp } from '@/server/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const handlers = toNextJsHandler(auth);

// Better Auth owns everything under /api/v1/auth/* (sign-in, sign-up, sign-out, session, OAuth
// callbacks, phone OTP; the admin plugin's endpoints are disabled). It applies its own origin (CSRF) checks and rate limits,
// keyed on the client IP that `withTrustedClientIp` derives from trusted proxy headers only.
export const GET = (request: Request): Promise<Response> => handlers.GET(withTrustedClientIp(request));
export const POST = async (request: Request): Promise<Response> => {
  // Sign-in, sign-up, OTP and reset attempts are also counted by our shared limiter, so the budget
  // holds across instances (Better Auth's own counters live in each instance's memory).
  const limited = env.isE2E ? null : await authRateLimitResponse(request);
  return limited ?? handlers.POST(withTrustedClientIp(request));
};
