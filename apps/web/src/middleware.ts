import { NextResponse, type NextRequest } from 'next/server';
import { LOCALE_HEADER, PATHNAME_HEADER, localeFromPath } from '@/i18n/config';

/** Better Auth session cookie (`tawla.session_token`, `__Secure-` prefixed over HTTPS). */
const SESSION_COOKIES = ['tawla.session_token', '__Secure-tawla.session_token'];

/**
 * Edge middleware, deliberately tiny:
 * - tells the i18n layer which locale a `/<locale>/…` SEO page was requested in (those are the only
 *   locale-prefixed routes; everything else uses the cookie) — nothing is redirected or rewritten;
 * - forwards the pathname so server components can build `?next=` links;
 * - bounces visitors without a session cookie away from `/dashboard` and `/admin` early. This is an
 *   optimisation only: the layouts and every API route do the real session + RBAC checks.
 */
export function middleware(request: NextRequest): NextResponse {
  const { pathname, search } = request.nextUrl;

  // Dev tools do not exist in production: a hard 404 here (the `/dev` layout checks again, but a
  // streamed not-found page would still answer with status 200).
  if (
    (pathname === '/dev' || pathname.startsWith('/dev/')) &&
    process.env.NODE_ENV === 'production' &&
    process.env.E2E !== '1'
  ) {
    return new NextResponse(null, { status: 404 });
  }

  if (pathname.startsWith('/dashboard') || pathname.startsWith('/admin')) {
    const hasSession = SESSION_COOKIES.some((name) => request.cookies.has(name));
    if (!hasSession) {
      const login = request.nextUrl.clone();
      login.pathname = '/login';
      login.search = `?next=${encodeURIComponent(pathname + search)}`;
      return NextResponse.redirect(login);
    }
  }

  const headers = new Headers(request.headers);
  // Never trust these from the outside.
  headers.delete(LOCALE_HEADER);
  headers.set(PATHNAME_HEADER, pathname + search);
  const pathLocale = localeFromPath(pathname);
  if (pathLocale) headers.set(LOCALE_HEADER, pathLocale);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  // Pages only: skip the API, Next internals and static files.
  matcher: ['/((?!api/|_next/|favicon|icon|apple-icon|robots.txt|sitemap|manifest|.*\\.[\\w]+$).*)'],
};
