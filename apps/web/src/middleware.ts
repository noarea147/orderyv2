import { NextResponse, type NextRequest } from 'next/server';
import {
  LOCALE_HEADER,
  PATHNAME_HEADER,
  QR_SCAN_COOKIE,
  QR_SCAN_HEADER,
  QR_SCAN_WINDOW_SECONDS,
  localeFromPath,
} from '@/i18n/config';

/** The QR menu itself (`/q/<token>`), not the order pages under it. */
const QR_MENU_PATH = /^\/q\/[\w-]+\/?$/;

/** Better Auth session cookie (`ordery.session_token`, `__Secure-` prefixed over HTTPS). */
const SESSION_COOKIES = ['ordery.session_token', '__Secure-ordery.session_token'];

/**
 * Edge middleware, deliberately tiny:
 * - tells the i18n layer which locale a `/<locale>/…` SEO page was requested in (those are the only
 *   locale-prefixed routes; everything else uses the cookie) — nothing is redirected or rewritten;
 * - forwards the pathname so server components can build `?next=` links;
 * - tells the QR menu page whether the request is a new scan (pages cannot set cookies themselves);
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
  headers.delete(QR_SCAN_HEADER);
  headers.set(PATHNAME_HEADER, pathname + search);
  const pathLocale = localeFromPath(pathname);
  if (pathLocale) headers.set(LOCALE_HEADER, pathLocale);

  if (request.method === 'GET' && QR_MENU_PATH.test(pathname) && !request.headers.has('next-router-prefetch')) {
    if (!request.cookies.has(QR_SCAN_COOKIE)) headers.set(QR_SCAN_HEADER, '1');
    const response = NextResponse.next({ request: { headers } });
    // Sliding window: a guest who keeps the menu open during the meal is still one scan.
    response.cookies.set(QR_SCAN_COOKIE, '1', {
      path: pathname.replace(/\/$/, ''),
      maxAge: QR_SCAN_WINDOW_SECONDS,
      sameSite: 'lax',
      httpOnly: true,
    });
    return response;
  }
  return NextResponse.next({ request: { headers } });
}

export const config = {
  // Pages only: skip the API, Next internals and static files.
  matcher: ['/((?!api/|_next/|favicon|icon|apple-icon|robots.txt|sitemap|manifest|.*\\.[\\w]+$).*)'],
};
