'use client';

import { inferAdditionalFields, phoneNumberClient } from 'better-auth/client/plugins';
import { createAuthClient } from 'better-auth/react';
import { sameOriginPath } from './safe-path';

/**
 * Browser client of Better Auth (same origin, cookie session):
 *
 *   await authClient.signIn.email({ email, password });
 *   await authClient.signUp.email({ name, email, password, locale });
 *   await authClient.phoneNumber.sendOtp({ phoneNumber });  await authClient.phoneNumber.verify({ phoneNumber, code });
 *   await authClient.signIn.social({ provider: 'google', callbackURL: '/' });
 *   await authClient.signOut();
 *   const { data: session } = authClient.useSession();
 */
export const authClient = createAuthClient({
  basePath: '/api/v1/auth',
  plugins: [
    phoneNumberClient(),
    inferAdditionalFields({ user: { contactPhone: { type: 'string', required: false }, locale: { type: 'string', required: false } } }),
  ],
});

/** Only same-origin paths are accepted as post-login destinations (no open redirects). */
export function safeNextPath(next: string | null | undefined, fallback = '/'): string {
  return sameOriginPath(next) ?? fallback;
}
