import { toNextJsHandler } from 'better-auth/next-js';
import { auth } from '@/server/auth/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Better Auth owns everything under /api/v1/auth/* (sign-in, sign-up, sign-out, session, OAuth
// callbacks, phone OTP, admin plugin). It applies its own origin (CSRF) checks and rate limits.
export const { GET, POST } = toNextJsHandler(auth);
