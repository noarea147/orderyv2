import { idSchema, paginationQuerySchema } from '@ordery/shared';
import { z } from 'zod';
import { authorize, route } from '@/server/api';
import { listAuditLog } from '@/server/admin/audit-log';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const GET = route({
  summary: 'Audit log, newest first. Filters: actorId, actor (email / name), action (exact substring, or prefix ending with "."), entity, entityId, from / to (YYYY-MM-DD, UTC)',
  tags: ['admin'],
  auth: 'admin',
  query: paginationQuerySchema.extend({
    actorId: idSchema.optional(),
    actor: z.string().trim().max(120).optional(),
    action: z.string().trim().max(80).optional(),
    entity: z.string().trim().max(60).optional(),
    entityId: z.string().trim().max(120).optional(),
    from: day.optional(),
    to: day.optional(),
  }),
  handler: async ({ auth, query }) => {
    authorize(auth, 'audit:read');
    return listAuditLog({
      ...query,
      from: query.from ? new Date(`${query.from}T00:00:00.000Z`) : undefined,
      to: query.to ? new Date(Date.parse(`${query.to}T00:00:00.000Z`) + 86_400_000) : undefined,
    });
  },
});
