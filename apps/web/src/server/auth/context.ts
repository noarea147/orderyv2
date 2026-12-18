/**
 * Who is calling: session user + everything RBAC needs (owned businesses, staff roles).
 * Works for cookie sessions (web) and `Authorization: Bearer` tokens (mobile) alike.
 */
import { prisma } from '@ordery/db';
import {
  GUEST,
  toLocale,
  type Actor,
  type Locale,
  type PlanCode,
  type StaffRole,
  type UserRole,
  type VenueStatus,
} from '@ordery/shared';
import { auth } from './auth';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  /** `+216XXXXXXXX` or null. */
  phone: string | null;
  avatar: string | null;
  locale: Locale;
  role: UserRole;
  banned: boolean;
}

export interface BusinessMembership {
  id: string;
  displayName: string;
  planCode: PlanCode;
  verified: boolean;
}

export interface VenueMembership {
  id: string;
  slug: string;
  name: string;
  businessId: string;
  status: VenueStatus;
  /** `owner` (venue of a business the user owns) or the staff sub-role. */
  role: 'owner' | StaffRole;
}

export interface Memberships {
  /** Businesses the user owns. */
  businesses: BusinessMembership[];
  /** Every venue the user can open in the dashboard (owned + staff), owned first, by name. */
  venues: VenueMembership[];
}

export interface AuthContext {
  /** null for guests. */
  user: AuthUser | null;
  /** Session id / expiry (null for guests). */
  session: { id: string; expiresAt: Date; impersonatedBy: string | null } | null;
  /** How the request authenticated. */
  via: 'cookie' | 'bearer' | 'none';
  /** The `Actor` to feed `can()` of `@ordery/shared`. */
  actor: Actor;
  memberships: Memberships;
  isAdmin: boolean;
}

const EMPTY_MEMBERSHIPS: Memberships = { businesses: [], venues: [] };

export const GUEST_CONTEXT: AuthContext = {
  user: null,
  session: null,
  via: 'none',
  actor: GUEST,
  memberships: EMPTY_MEMBERSHIPS,
  isAdmin: false,
};

/** Loads owned businesses, their venues and staff roles of a user. */
export async function loadMemberships(userId: string): Promise<Memberships> {
  const [businesses, staffRows] = await Promise.all([
    prisma.business.findMany({
      where: { ownerId: userId },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        displayName: true,
        verified: true,
        plan: { select: { code: true } },
        venues: {
          orderBy: { name: 'asc' },
          select: { id: true, slug: true, name: true, businessId: true, status: true },
        },
      },
    }),
    prisma.venueStaff.findMany({
      where: { userId },
      select: {
        role: true,
        venue: { select: { id: true, slug: true, name: true, businessId: true, status: true } },
      },
    }),
  ]);

  const venues: VenueMembership[] = [];
  const seen = new Set<string>();
  for (const business of businesses) {
    for (const venue of business.venues) {
      seen.add(venue.id);
      venues.push({ ...venue, role: 'owner' });
    }
  }
  const staffVenues = staffRows
    .filter((row) => !seen.has(row.venue.id))
    .map((row): VenueMembership => ({ ...row.venue, role: row.role }))
    .sort((a, b) => a.name.localeCompare(b.name));
  venues.push(...staffVenues);

  return {
    businesses: businesses.map((b) => ({
      id: b.id,
      displayName: b.displayName,
      planCode: b.plan.code,
      verified: b.verified,
    })),
    venues,
  };
}

/** Builds the shared `Actor` from a user + memberships. */
export function toActor(user: AuthUser, memberships: Memberships): Actor {
  return {
    id: user.id,
    role: user.role === 'admin' ? 'admin' : 'customer',
    ownedBusinessIds: memberships.businesses.map((b) => b.id),
    staff: memberships.venues
      .filter((v): v is VenueMembership & { role: StaffRole } => v.role !== 'owner')
      .map((v) => ({ venueId: v.id, role: v.role })),
    banned: user.banned,
  };
}

interface RawSessionUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image?: string | null;
  role?: string | null;
  banned?: boolean | null;
  phoneNumber?: string | null;
  locale?: string | null;
}

function toAuthUser(raw: RawSessionUser): AuthUser {
  return {
    id: raw.id,
    name: raw.name,
    email: raw.email,
    emailVerified: raw.emailVerified,
    phone: raw.phoneNumber ?? null,
    avatar: raw.image ?? null,
    locale: toLocale(raw.locale),
    role: raw.role === 'admin' ? 'admin' : 'customer',
    banned: raw.banned === true,
  };
}

/**
 * Resolves the caller of a request. Never throws for missing / invalid credentials: guests get
 * `GUEST_CONTEXT`-like values (`user: null`).
 *
 *   const ctx = await getAuthContext(request);
 *   if (!ctx.user) …
 */
export async function getAuthContext(source: Request | Headers): Promise<AuthContext> {
  const headers = source instanceof Headers ? source : source.headers;
  const hasBearer = /^bearer\s+\S+/i.test(headers.get('authorization') ?? '');
  if (!hasBearer && !headers.get('cookie')) return GUEST_CONTEXT;

  const result = await auth.api.getSession({ headers }).catch(() => null);
  if (!result?.user) return GUEST_CONTEXT;

  const user = toAuthUser(result.user as RawSessionUser);
  const memberships = await loadMemberships(user.id);
  const session = result.session as { id: string; expiresAt: Date; impersonatedBy?: string | null };
  return {
    user,
    session: {
      id: session.id,
      expiresAt: new Date(session.expiresAt),
      impersonatedBy: session.impersonatedBy ?? null,
    },
    via: hasBearer ? 'bearer' : 'cookie',
    actor: toActor(user, memberships),
    memberships,
    isAdmin: user.role === 'admin',
  };
}
