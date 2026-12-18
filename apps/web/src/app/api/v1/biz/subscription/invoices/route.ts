import { idSchema, paginationQuerySchema } from '@ordery/shared';
import { route } from '@/server/api';
import { listInvoices, resolveBusiness } from '@/server/billing/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Payments of the business (subscriptions, boosts, banners, physical menus), newest first',
  tags: ['biz:billing'],
  auth: 'user',
  query: paginationQuerySchema.extend({ businessId: idSchema.optional() }),
  handler: async ({ auth, query }) => {
    const business = await resolveBusiness(auth, query.businessId, 'subscription:read');
    return listInvoices(business.id, { cursor: query.cursor, limit: query.limit });
  },
});
