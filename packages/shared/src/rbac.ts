/**
 * RBAC: one pure helper `can(user, action, resource)` for every role in spec §4.
 * No database access here — the API builds an `Actor` (session + owned businesses + staff rows)
 * and a `ResourceRef` (the ids the target belongs to), then asks `can`.
 */
import type { StaffRole } from './constants/domain';

export type ActorRole = 'guest' | 'customer' | 'admin';

export interface StaffMembership {
  venueId: string;
  role: StaffRole;
}

export interface Actor {
  /** null for guests. */
  id: string | null;
  role: ActorRole;
  /** Businesses this user owns. */
  ownedBusinessIds?: readonly string[];
  /** Venues this user works at, with the sub-role. */
  staff?: readonly StaffMembership[];
  /** Banned users keep read-only public access. */
  banned?: boolean;
}

export const GUEST: Actor = { id: null, role: 'guest' };

export interface ResourceRef {
  /** Business the resource belongs to (ownership check). */
  businessId?: string | null;
  /** Venue the resource belongs to (staff check). */
  venueId?: string | null;
  /** User who owns the resource (own review, own order, own account). */
  userId?: string | null;
}

/** Effective role of an actor on a given resource. */
export type ScopedRole = 'admin' | 'owner' | StaffRole | 'customer' | 'guest';

const PUBLIC_ACTIONS = [
  'venue:read',
  'menu:read',
  'review:read',
  'event:read',
  'qr:scan',
  'analytics:track',
  /** Guests may order from the QR web menu (name + phone); the API checks the QR context. */
  'order:create',
] as const;

const CUSTOMER_ACTIONS = [
  'favorite:manage',
  'follow:manage',
  'review:create',
  'review:report',
  'notification:read',
  'push_token:register',
  'business:create',
  'staff_invite:accept',
] as const;

/** Allowed only on a resource the actor owns (`resource.userId === actor.id`). */
const SELF_ACTIONS = [
  'review:update_own',
  'review:delete_own',
  'order:read_own',
  'order:cancel_own',
  'account:read',
  'account:update',
  'account:delete',
] as const;

/** Business-scoped actions and the scoped roles allowed (the business owner is always allowed). */
const BUSINESS_MATRIX = {
  // business & billing — owner only
  'business:read': ['manager'],
  'business:update': [],
  'business:delete': [],
  'venue:create': [],
  'venue:delete': [],
  'subscription:read': [],
  'subscription:manage': [],
  'billing:manage': [],
  'boost:purchase': [],
  'banner:submit': [],
  'physical_menu:pay': [],
  // venue management
  'venue:read_private': ['manager', 'waiter', 'editor'],
  'venue:update': ['manager'],
  'venue:publish': ['manager'],
  'venue:settings': ['manager'],
  'hours:write': ['manager'],
  'photo:write': ['manager', 'editor'],
  'table:read': ['manager', 'waiter'],
  'table:write': ['manager'],
  // menu
  'menu:write': ['manager', 'editor'],
  'menu:import': ['manager', 'editor'],
  'menu:translate': ['manager', 'editor'],
  'menu:bulk_price': ['manager', 'editor'],
  /** Mark items sold out / available again. */
  'menu:availability': ['manager', 'editor', 'waiter'],
  // events
  'event:write': ['manager', 'editor'],
  // orders
  'order:board': ['manager', 'waiter'],
  'order:update_status': ['manager', 'waiter'],
  'order:settings': ['manager'],
  'order:history': ['manager', 'waiter'],
  'order:export': ['manager'],
  // reviews
  'review:reply': ['manager'],
  'review:report_as_venue': ['manager'],
  // analytics
  'analytics:read': ['manager'],
  // staff
  'staff:read': ['manager'],
  'staff:manage': ['manager'],
  // boosts & banners (read only for managers; buying is billing)
  'boost:read': ['manager'],
  'banner:read': ['manager'],
  // physical menu
  'physical_menu:read': ['manager', 'editor'],
  'physical_menu:order': ['manager'],
  'physical_menu:approve_proof': ['manager'],
  'physical_menu:swap_guide': ['manager', 'editor', 'waiter'],
  'physical_menu:mark_synced': ['manager', 'editor'],
} as const satisfies Record<string, readonly StaffRole[]>;

const ADMIN_ACTIONS = [
  'admin:access',
  'admin:dashboard',
  'venue:verify',
  'venue:suspend',
  'venue:impersonate',
  'review:moderate',
  'user:read',
  'user:ban',
  'user:set_role',
  'user:export',
  'user:delete',
  'boost:admin',
  'banner:approve',
  'physical_menu:fulfil',
  'physical_menu_template:manage',
  'plan:manage',
  'pricing:manage',
  'content:manage',
  'audit:read',
] as const;

export type PublicAction = (typeof PUBLIC_ACTIONS)[number];
export type CustomerAction = (typeof CUSTOMER_ACTIONS)[number];
export type SelfAction = (typeof SELF_ACTIONS)[number];
export type BusinessAction = keyof typeof BUSINESS_MATRIX;
export type AdminAction = (typeof ADMIN_ACTIONS)[number];
export type Action = PublicAction | CustomerAction | SelfAction | BusinessAction | AdminAction;

export const ALL_ACTIONS: readonly Action[] = [
  ...PUBLIC_ACTIONS,
  ...CUSTOMER_ACTIONS,
  ...SELF_ACTIONS,
  ...(Object.keys(BUSINESS_MATRIX) as BusinessAction[]),
  ...ADMIN_ACTIONS,
];

const PUBLIC_SET: ReadonlySet<string> = new Set(PUBLIC_ACTIONS);
const CUSTOMER_SET: ReadonlySet<string> = new Set(CUSTOMER_ACTIONS);
const SELF_SET: ReadonlySet<string> = new Set(SELF_ACTIONS);
const ADMIN_SET: ReadonlySet<string> = new Set(ADMIN_ACTIONS);
/** Public actions that write data: banned users lose them. */
const PUBLIC_WRITE_SET: ReadonlySet<string> = new Set<PublicAction>(['order:create']);

function isBusinessAction(action: string): action is BusinessAction {
  return Object.prototype.hasOwnProperty.call(BUSINESS_MATRIX, action);
}

export function isOwnerOf(actor: Actor, resource: ResourceRef | undefined): boolean {
  return !!resource?.businessId && !!actor.ownedBusinessIds?.includes(resource.businessId);
}

export function staffRoleAt(actor: Actor, venueId: string | null | undefined): StaffRole | null {
  if (!venueId) return null;
  return actor.staff?.find((s) => s.venueId === venueId)?.role ?? null;
}

/** The strongest role the actor has on the resource: admin > owner > staff role > customer > guest. */
export function scopedRole(actor: Actor, resource?: ResourceRef): ScopedRole {
  if (actor.role === 'admin') return 'admin';
  if (isOwnerOf(actor, resource)) return 'owner';
  const staff = staffRoleAt(actor, resource?.venueId);
  if (staff) return staff;
  return actor.id ? 'customer' : 'guest';
}

/**
 * Authorization check.
 *  - Admins can do everything.
 *  - Public actions: everyone (banned users cannot place orders).
 *  - Customer actions: any signed-in, non-banned user.
 *  - Self actions: signed-in user on their own resource (`resource.userId === actor.id`).
 *  - Business actions: the owner of `resource.businessId`, or staff at `resource.venueId` whose
 *    sub-role is listed for the action. Without a resource the check fails (deny by default).
 *  - Admin actions: admins only.
 */
export function can(
  actor: Actor | null | undefined,
  action: Action,
  resource?: ResourceRef,
): boolean {
  const user = actor ?? GUEST;
  if (user.role === 'admin' && user.id && !user.banned) return true;

  if (PUBLIC_SET.has(action)) return !(user.banned && PUBLIC_WRITE_SET.has(action));
  if (!user.id || user.role === 'guest' || user.banned) return false;

  if (CUSTOMER_SET.has(action)) return true;
  if (SELF_SET.has(action)) return !!resource?.userId && resource.userId === user.id;
  if (ADMIN_SET.has(action)) return false;

  if (isBusinessAction(action)) {
    if (isOwnerOf(user, resource)) return true;
    const role = staffRoleAt(user, resource?.venueId);
    if (!role) return false;
    return (BUSINESS_MATRIX[action] as readonly StaffRole[]).includes(role);
  }
  return false;
}

export class ForbiddenError extends Error {
  readonly code = 'FORBIDDEN' as const;
  readonly action: Action;
  constructor(action: Action) {
    super(`Forbidden: ${action}`);
    this.name = 'ForbiddenError';
    this.action = action;
  }
}

/** Throws {@link ForbiddenError} when the actor may not perform the action. */
export function assertCan(
  actor: Actor | null | undefined,
  action: Action,
  resource?: ResourceRef,
): void {
  if (!can(actor, action, resource)) throw new ForbiddenError(action);
}

/** Every action the actor may perform on a resource — handy for building UI menus. */
export function allowedActions(actor: Actor | null | undefined, resource?: ResourceRef): Action[] {
  return ALL_ACTIONS.filter((a) => can(actor, a, resource));
}

/** Does the user have any business access at all (owner or staff)? Used to show the dashboard link. */
export function hasDashboardAccess(actor: Actor | null | undefined): boolean {
  if (!actor?.id || actor.banned) return false;
  return (
    actor.role === 'admin' ||
    (actor.ownedBusinessIds?.length ?? 0) > 0 ||
    (actor.staff?.length ?? 0) > 0
  );
}
