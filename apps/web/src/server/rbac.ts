/**
 * Server-side authorization: `can()` of `@ordery/shared` + the database lookups that turn an id
 * into the `{ businessId, venueId }` it belongs to (ownership checks, spec §12).
 */
import { prisma, type VenueStatus } from '@ordery/db';
import { can, type Action, type ResourceRef } from '@ordery/shared';
import type { AuthContext, AuthUser } from './auth/context';
import { ApiError } from './errors';

/**
 * Throws 401 (`UNAUTHORIZED`) for guests and 403 (`FORBIDDEN`) for signed-in users when the actor
 * may not perform `action` on `resource`.
 *
 *   authorize(ctx.auth, 'menu:write', { businessId: venue.businessId, venueId: venue.id });
 */
export function authorize(auth: AuthContext, action: Action, resource?: ResourceRef): void {
  if (can(auth.actor, action, resource)) return;
  if (!auth.user) throw new ApiError('UNAUTHORIZED');
  if (auth.user.banned) throw new ApiError('FORBIDDEN', 'This account is suspended');
  throw new ApiError('FORBIDDEN', undefined, { details: { action } });
}

/** Non-throwing variant for conditional UI / response shaping. */
export function isAllowed(auth: AuthContext, action: Action, resource?: ResourceRef): boolean {
  return can(auth.actor, action, resource);
}

/** The signed-in user or a 401. */
export function requireAuthUser(auth: AuthContext): AuthUser {
  if (!auth.user) throw new ApiError('UNAUTHORIZED');
  if (auth.user.banned) throw new ApiError('FORBIDDEN', 'This account is suspended');
  return auth.user;
}

/** Admin or a 403 (401 for guests). */
export function requireAdmin(auth: AuthContext): AuthUser {
  const user = requireAuthUser(auth);
  if (user.role !== 'admin') throw new ApiError('FORBIDDEN');
  return user;
}

export interface VenueRef {
  id: string;
  businessId: string;
  slug: string;
  name: string;
  status: VenueStatus;
}

/**
 * Loads the venue (404 when it does not exist) and checks that the caller may perform `action`
 * on it: the owner of its business, a staff member whose sub-role allows the action, or an admin.
 * To hide the existence of other businesses' venues, callers with no relation to the venue get a
 * 404 as well.
 *
 *   const venue = await requireVenueAccess(ctx.auth, params.venueId, 'menu:write');
 */
export async function requireVenueAccess(
  auth: AuthContext,
  venueId: string,
  action: Action,
): Promise<VenueRef> {
  requireAuthUser(auth);
  const venue = await prisma.venue.findUnique({
    where: { id: venueId },
    select: { id: true, businessId: true, slug: true, name: true, status: true },
  });
  if (!venue) throw new ApiError('NOT_FOUND', 'Venue not found');
  const resource: ResourceRef = { businessId: venue.businessId, venueId: venue.id };
  if (!can(auth.actor, action, resource)) {
    const related =
      auth.isAdmin ||
      auth.memberships.businesses.some((b) => b.id === venue.businessId) ||
      auth.memberships.venues.some((v) => v.id === venue.id);
    if (!related) throw new ApiError('NOT_FOUND', 'Venue not found');
    authorize(auth, action, resource);
  }
  return venue;
}

export interface BusinessRef {
  id: string;
  ownerId: string;
  displayName: string;
  planId: string;
}

/** Loads the business and checks `action` on it (404 for unrelated callers). */
export async function requireBusinessAccess(
  auth: AuthContext,
  businessId: string,
  action: Action,
): Promise<BusinessRef> {
  requireAuthUser(auth);
  const business = await prisma.business.findUnique({
    where: { id: businessId },
    select: { id: true, ownerId: true, displayName: true, planId: true },
  });
  if (!business) throw new ApiError('NOT_FOUND', 'Business not found');
  if (!can(auth.actor, action, { businessId: business.id })) {
    const related = auth.isAdmin || business.ownerId === auth.user?.id;
    if (!related) throw new ApiError('NOT_FOUND', 'Business not found');
    authorize(auth, action, { businessId: business.id });
  }
  return business;
}

/** The caller must own the business (admins pass too). */
export async function requireBusinessOwner(auth: AuthContext, businessId: string): Promise<BusinessRef> {
  const user = requireAuthUser(auth);
  const business = await prisma.business.findUnique({
    where: { id: businessId },
    select: { id: true, ownerId: true, displayName: true, planId: true },
  });
  if (!business || (business.ownerId !== user.id && !auth.isAdmin)) {
    throw new ApiError('NOT_FOUND', 'Business not found');
  }
  return business;
}

/**
 * Resolves the venue of a nested resource and checks access in one go. Pass a loader that returns
 * the venue id of the entity (or null when it does not exist):
 *
 *   const venue = await requireVenueAccessVia(ctx.auth, 'menu:write', () =>
 *     prisma.menuItem.findUnique({ where: { id }, select: { section: { select: { menu: { select: { venueId: true } } } } } })
 *       .then((row) => row?.section.menu.venueId ?? null));
 */
export async function requireVenueAccessVia(
  auth: AuthContext,
  action: Action,
  loadVenueId: () => Promise<string | null | undefined>,
): Promise<VenueRef> {
  requireAuthUser(auth);
  const venueId = await loadVenueId();
  if (!venueId) throw new ApiError('NOT_FOUND');
  return requireVenueAccess(auth, venueId, action);
}
