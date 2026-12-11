import { toNextJsHandler } from 'better-auth/next-js';
import { auth } from '@/server/auth/auth';
import { withTrustedClientIp } from '@/server/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const handlers = toNextJsHandler(auth);

// Better Auth owns everything under /api/v1/auth/* (sign-in, sign-up, sign-out, session, OAuth
// callbacks, phone OTP; the admin plugin's endpoints are disabled). It applies its own origin (CSRF) checks and rate limits,
// keyed on the client IP that `withTrustedClientIp` derives from trusted proxy headers only.
export const GET = (request: Request): Promise<Response> => handlers.GET(withTrustedClientIp(request));
export const POST = (request: Request): Promise<Response> => handlers.POST(withTrustedClientIp(request));
