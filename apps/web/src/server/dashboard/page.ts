/**
 * Server helpers of the dashboard pages: the current venue, the caller's permissions on it and the
 * plan features, resolved once per request.
 */
import { prisma } from '@ordery/db';
import { hasFeature, type Action, type PlanFeature } from '@ordery/shared';
import { getSession, requireCurrentVenue } from '@/server/auth/session';
import type { BizVenueDto } from '@/components/dashboard/types';
import { toBizVenueDto } from '@/server/biz/venues';
import { getBusinessPlan } from '@/server/plan';
import { isAllowed } from '@/server/rbac';

export interface DashboardPageContext {
  venueId: string;
  businessId: string;
  role: string;
  /** Serializable venue DTO (same shape as `GET /biz/venues/:id`). */
  venue: BizVenueDto;
  can: (action: Action) => boolean;
  feature: (feature: PlanFeature) => boolean;
  planCode: string;
}

export async function dashboardPage(): Promise<DashboardPageContext> {
  const auth = await getSession();
  const membership = await requireCurrentVenue(auth);
  const [row, plan] = await Promise.all([
    prisma.venue.findUniqueOrThrow({ where: { id: membership.id } }),
    getBusinessPlan(membership.businessId),
  ]);
  const resource = { venueId: membership.id, businessId: membership.businessId };
  // Round-trip through JSON so the DTO is plain data for client components (dates → ISO strings).
  const venue = JSON.parse(JSON.stringify(toBizVenueDto(row, membership.role))) as BizVenueDto;
  return {
    venueId: membership.id,
    businessId: membership.businessId,
    role: membership.role,
    venue,
    can: (action) => isAllowed(auth, action, resource),
    feature: (feature) => hasFeature(plan.limits, feature),
    planCode: plan.code,
  };
}
