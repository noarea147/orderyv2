import { translate } from '@ordery/shared';
import { assertPlanFeature, getBusinessPlan, requireVenueAccess, route } from '@/server/api';
import { analyticsCsv, analyticsQuery, venueAnalytics } from '@/server/analytics/report';
import { requestLocale } from '@/server/public/context';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'CSV export of the analytics report (plan feature csvExport)',
  tags: ['biz:analytics'],
  auth: 'user',
  query: analyticsQuery,
  handler: async ({ auth, query, now, request }) => {
    const venue = await requireVenueAccess(auth, query.venueId, 'analytics:read');
    await assertPlanFeature(venue.businessId, 'csvExport');
    const plan = await getBusinessPlan(venue.businessId);
    const locale = requestLocale(request, auth);
    const report = await venueAnalytics(venue.id, query.days, plan.limits, { now, locale, generalQrLabel: translate(locale, 'growth.analytics.generalQr'), topLimit: 50 });
    const file = `ordery-${venue.slug}-${report.effectiveDays}j-${now.toISOString().slice(0, 10)}.csv`;
    return new Response(analyticsCsv(report), {
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="${file}"`,
        'cache-control': 'no-store',
      },
    });
  },
});
