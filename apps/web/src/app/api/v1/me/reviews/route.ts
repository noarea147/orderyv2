import { paginationQuerySchema } from '@ordery/shared';
import { route } from '@/server/api';
import { requestLocale } from '@/server/public/context';
import { listMyReviews } from '@/server/public/reviews';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'My reviews (any status) with their venue',
  tags: ['account', 'reviews'],
  auth: 'user',
  query: paginationQuerySchema,
  handler: ({ user, query, request, auth }) =>
    listMyReviews(user.id, query, requestLocale(request, auth)),
});
