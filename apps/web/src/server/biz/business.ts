/** Business DTO (dashboard). */
import { readTranslations, type Business, type Plan, type Subscription } from '@ordery/db';
import { resolvePlanLimits } from '@ordery/shared';

export function toBusinessDto(
  business: Business & {
    plan: Plan;
    subscription: Subscription | null;
    _count: { venues: number };
  },
) {
  return {
    id: business.id,
    legalName: business.legalName,
    displayName: business.displayName,
    taxId: business.taxId,
    phone: business.phone,
    email: business.email,
    verified: business.verified,
    venueCount: business._count.venues,
    plan: {
      code: business.plan.code,
      name: readTranslations(business.plan.name),
      priceMillimesMonthly: business.plan.priceMillimesMonthly,
      limits: resolvePlanLimits(business.plan.code, business.plan.limits),
    },
    subscription: business.subscription
      ? {
          status: business.subscription.status,
          currentPeriodEnd: business.subscription.currentPeriodEnd,
          cancelAtPeriodEnd: business.subscription.cancelAtPeriodEnd,
        }
      : null,
    createdAt: business.createdAt,
  };
}
