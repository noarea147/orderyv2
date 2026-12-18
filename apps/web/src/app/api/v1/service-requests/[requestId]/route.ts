import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { getServiceRequestForTable, serviceRequestDtoSchema } from '@/server/orders/service-requests';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'State of a service request, for the table that made it (`?qrToken=`)',
  tags: ['orders'],
  auth: 'public',
  params: z.object({ requestId: idSchema }),
  query: z.object({ qrToken: z.string().trim().min(8).max(64) }),
  response: serviceRequestDtoSchema,
  handler: ({ params, query }) => getServiceRequestForTable(params.requestId, query.qrToken),
});
