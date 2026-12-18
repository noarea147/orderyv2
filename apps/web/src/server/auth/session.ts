/**
 * Auth helpers for server components, layouts and server actions (they read the incoming request
 * through `next/headers`). Route handlers get the same data as `ctx.auth` from `route()`.
 */
import { hasDashboardAccess, type UserRole } from '@ordery/shared';
import { cookies, headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { cache } from 'react';
import { getAuthContext, type AuthContext, type AuthUser, type VenueMembership } from './context';

export const VENUE_COOKIE = 'ordery_venue';

/** Auth context of the current request, resolved once per render. */
export const getSession = cache(async (): Promise<AuthContext> => getAuthContext(await headers()));

export type SignedInContext = AuthContext & { user: AuthUser };

function loginUrl(next?: string): string {
  return next ? `/login?next=${encodeURIComponent(next)}` : '/login';
}

/**
 * Returns the signed-in context or redirects to `/login?next=…`.
 * @param next path to come back to after login (default: none).
 */
export async function requireUser(next?: string): Promise<SignedInContext> {
  const ctx = await getSession();
  if (!ctx.user || ctx.user.banned) redirect(loginUrl(next));
  return ctx as SignedInContext;
}

/** Like `requireUser`, and the user must have the platform role (`admin`); others get a 404. */
export async function requireRole(role: UserRole, next?: string): Promise<SignedInContext> {
  const ctx = await requireUser(next);
  if (role === 'admin' && ctx.user.role !== 'admin') notFound();
  return ctx;
}

/**
 * Signed-in user who owns a business or works at a venue. Users without any (fresh owner
 * sign-ups) are sent to the onboarding wizard.
 */
export async function requireDashboardUser(next = '/dashboard'): Promise<SignedInContext> {
  const ctx = await requireUser(next);
  if (!hasDashboardAccess(ctx.actor) && !ctx.isAdmin) redirect('/dashboard/onboarding');
  return ctx;
}

/**
 * The venue the dashboard is currently showing: the one stored in the `ordery_venue` cookie when
 * the user still has access to it, else their first venue. `null` when they have none.
 */
export async function getCurrentVenue(ctx?: AuthContext): Promise<VenueMembership | null> {
  const context = ctx ?? (await getSession());
  const venues = context.memberships.venues;
  if (venues.length === 0) return null;
  const selected = (await cookies()).get(VENUE_COOKIE)?.value;
  return venues.find((v) => v.id === selected) ?? venues[0] ?? null;
}

/** `getCurrentVenue()` or a redirect to the onboarding wizard when the user has no venue yet. */
export async function requireCurrentVenue(ctx?: AuthContext): Promise<VenueMembership> {
  const venue = await getCurrentVenue(ctx);
  if (!venue) redirect('/dashboard/onboarding');
  return venue;
}
