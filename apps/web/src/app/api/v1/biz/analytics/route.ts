import { translate } from '@ordery/shared';
import { getBusinessPlan, requireVenueAccess, route } from '@/server/api';
import { analyticsQuery, venueAnalytics } from '@/server/analytics/report';
import { requestLocale } from '@/server/public/context';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary:
    'Venue analytics for 7 / 30 / 90 days (bounded by the plan): KPIs + previous period, daily series, QR scans by table, top items, sources, busiest hours',
  tags: ['biz:analytics'],
  auth: 'user',
  query: analyticsQuery,
  handler: async ({ auth, query, now, request }) => {
    const venue = await requireVenueAccess(auth, query.venueId, 'analytics:read');
    const plan = await getBusinessPlan(venue.businessId);
    const locale = requestLocale(request, auth);
    return venueAnalytics(venue.id, query.days, plan.limits, { now, locale, generalQrLabel: translate(locale, 'growth.analytics.generalQr') });
  },
});
