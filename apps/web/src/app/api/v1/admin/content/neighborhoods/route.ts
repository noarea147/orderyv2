import { neighborhoodSuggestionSchema } from '@ordery/shared';
import { z } from 'zod';
import { authorize, route } from '@/server/api';
import { createNeighborhood } from '@/server/admin/content';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Add a neighborhood suggestion (slug generated; 409 when the name exists in the governorate)',
  tags: ['admin'],
  auth: 'admin',
  status: 201,
  body: neighborhoodSuggestionSchema.extend({ active: z.boolean().optional() }),
  handler: async ({ auth, body }) => {
    authorize(auth, 'content:manage');
    return createNeighborhood(body, auth);
  },
});
