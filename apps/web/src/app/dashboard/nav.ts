import { can, type Action, type Actor } from '@ordery/shared';
import type { ShellIcon } from '@/components/shell/app-shell';

/** Every section of the business dashboard, with the permission that makes it visible. */
export const DASHBOARD_SECTIONS: {
  key: ShellIcon &
    (
      | 'overview'
      | 'menu'
      | 'hours'
      | 'events'
      | 'tables'
      | 'orders'
      | 'reviews'
      | 'analytics'
      | 'boosts'
      | 'physicalMenu'
      | 'billing'
      | 'staff'
      | 'settings'
    );
  href: string;
  /** Shown when the actor can do this on the current venue. */
  action: Action;
  group: 'daily' | 'venue' | 'growth' | 'account';
}[] = [
  { key: 'overview', href: '/dashboard', action: 'venue:read_private', group: 'daily' },
  { key: 'orders', href: '/dashboard/orders', action: 'order:board', group: 'daily' },
  { key: 'menu', href: '/dashboard/menu', action: 'menu:availability', group: 'daily' },
  { key: 'reviews', href: '/dashboard/reviews', action: 'review:reply', group: 'daily' },
  { key: 'hours', href: '/dashboard/hours', action: 'hours:write', group: 'venue' },
  { key: 'events', href: '/dashboard/events', action: 'event:write', group: 'venue' },
  { key: 'tables', href: '/dashboard/tables', action: 'table:read', group: 'venue' },
  { key: 'physicalMenu', href: '/dashboard/physical-menu', action: 'physical_menu:swap_guide', group: 'venue' },
  { key: 'analytics', href: '/dashboard/analytics', action: 'analytics:read', group: 'growth' },
  { key: 'boosts', href: '/dashboard/boosts', action: 'boost:read', group: 'growth' },
  { key: 'staff', href: '/dashboard/staff', action: 'staff:read', group: 'account' },
  { key: 'billing', href: '/dashboard/billing', action: 'subscription:read', group: 'account' },
  { key: 'settings', href: '/dashboard/settings', action: 'venue:settings', group: 'account' },
];

/** Sections the actor may open for a venue (owner: all; staff: by sub-role; none without a venue). */
export function visibleSections(actor: Actor, venue: { id: string; businessId: string } | null) {
  if (!venue) return DASHBOARD_SECTIONS.filter((section) => section.key === 'overview');
  const resource = { businessId: venue.businessId, venueId: venue.id };
  return DASHBOARD_SECTIONS.filter((section) => can(actor, section.action, resource));
}
