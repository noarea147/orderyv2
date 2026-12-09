import { auth } from '@/server/auth/auth';
import { assertCsrf } from '@/server/csrf';
import { isApiError } from '@/server/errors';
import { requestOrigin } from '@/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * `POST /logout` — ends the session and redirects home (works without JavaScript:
 * `<form method="post" action="/logout">`). Client code can also call `authClient.signOut()`.
 */
export async function POST(request: Request): Promise<Response> {
  try {
    assertCsrf(request);
  } catch (error) {
    if (isApiError(error)) return new Response('Forbidden', { status: 403 });
    throw error;
  }
  const headers = new Headers({ location: `${requestOrigin(request)}/` });
  try {
    const result = await auth.api.signOut({ headers: request.headers, asResponse: true });
    // Forward the cookie-clearing headers of Better Auth.
    for (const cookie of result.headers.getSetCookie()) headers.append('set-cookie', cookie);
  } catch {
    // No valid session: nothing to end.
  }
  return new Response(null, { status: 303, headers });
}

/** `GET /logout` shows a tiny confirmation page instead of signing out (no logout CSRF). */
export function GET(request: Request): Response {
  return Response.redirect(`${requestOrigin(request)}/logout/confirm`, 307);
}
