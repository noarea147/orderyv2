import { route } from '@/server/api';
import {
  createServiceRequest,
  serviceRequestCreateSchema,
  serviceRequestDtoSchema,
} from '@/server/orders/service-requests';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: '"Call the waiter" / "Request the bill" from a table QR (shows live on the order board)',
  tags: ['orders'],
  auth: 'public',
  body: serviceRequestCreateSchema,
  rateLimit: { name: 'service-requests', limit: 10, windowSec: 600, by: 'ip' },
  status: 201,
  response: serviceRequestDtoSchema,
  handler: async ({ body, now }) => (await createServiceRequest(body, now)).request,
});
