import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { acknowledgeServiceRequest, serviceRequestDtoSchema } from '@/server/orders/service-requests';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const PATCH = route({
  summary: 'Acknowledge a "call waiter" / "bill" request (removes it from the service lane)',
  tags: ['biz', 'orders'],
  auth: 'user',
  params: z.object({ requestId: idSchema }),
  body: z.object({ status: z.literal('acknowledged') }),
  response: serviceRequestDtoSchema,
  handler: ({ auth, params, now }) => acknowledgeServiceRequest(auth, params.requestId, now),
});
