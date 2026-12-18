import { idSchema, neighborhoodSuggestionSchema } from '@ordery/shared';
import { z } from 'zod';
import { authorize, route } from '@/server/api';
import { deleteNeighborhood, updateNeighborhood } from '@/server/admin/content';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ id: idSchema });

export const PATCH = route({
  summary: 'Edit or (de)activate a neighborhood suggestion',
  tags: ['admin'],
  auth: 'admin',
  params,
  body: neighborhoodSuggestionSchema.partial().extend({ active: z.boolean().optional() }),
  handler: async ({ auth, params, body }) => {
    authorize(auth, 'content:manage');
    return updateNeighborhood(params.id, body, auth);
  },
});

export const DELETE = route({
  summary: 'Delete a neighborhood suggestion (venues keep their free-text neighborhood)',
  tags: ['admin'],
  auth: 'admin',
  params,
  handler: async ({ auth, params }) => {
    authorize(auth, 'content:manage');
    return deleteNeighborhood(params.id, auth);
  },
});
