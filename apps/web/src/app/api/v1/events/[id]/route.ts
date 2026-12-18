import { eventDtoSchema, idSchema } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { getEvent } from '@/server/public/events';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'One event (next occurrence)',
  tags: ['public', 'events'],
  auth: 'public',
  params: z.object({ id: idSchema }),
  response: eventDtoSchema,
  handler: ({ params, now }) => getEvent(params.id, now),
});
