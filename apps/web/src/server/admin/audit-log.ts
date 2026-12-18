/** Audit log viewer (spec §10): filters by actor, action prefix, entity, entity id and date range. */
import { prisma, type Prisma } from '@ordery/db';
import { decodeCursor, encodeCursor } from '../pagination';

export interface AuditRow {
  id: string;
  actor: { id: string | null; name: string; email: string | null };
  action: string;
  entity: string;
  entityId: string;
  diff: unknown;
  createdAt: string;
}

export interface AuditQuery {
  actorId?: string;
  /** Matches the actor label (email) or name. */
  actor?: string;
  /** Exact action, or a prefix when it ends with `.` / `*` (e.g. `venue.`). */
  action?: string;
  entity?: string;
  entityId?: string;
  from?: Date;
  to?: Date;
  cursor?: string;
  limit: number;
}

export async function listAuditLog(query: AuditQuery) {
  const action = query.action?.trim();
  const where: Prisma.AuditLogWhereInput = {
    ...(query.actorId ? { actorId: query.actorId } : {}),
    ...(query.actor
      ? {
          OR: [
            { actorLabel: { contains: query.actor, mode: 'insensitive' } },
            { actor: { name: { contains: query.actor, mode: 'insensitive' } } },
          ],
        }
      : {}),
    ...(action
      ? action.endsWith('.') || action.endsWith('*')
        ? { action: { startsWith: action.replace(/\*$/, '') } }
        : { action: { contains: action } }
      : {}),
    ...(query.entity ? { entity: query.entity } : {}),
    ...(query.entityId ? { entityId: query.entityId } : {}),
    ...(query.from || query.to
      ? { createdAt: { ...(query.from ? { gte: query.from } : {}), ...(query.to ? { lt: query.to } : {}) } }
      : {}),
  };
  const after = query.cursor ? decodeCursor<{ c: string; id: string }>(query.cursor) : null;
  const cursorWhere: Prisma.AuditLogWhereInput = after
    ? { OR: [{ createdAt: { lt: new Date(after.c) } }, { createdAt: new Date(after.c), id: { lt: after.id } }] }
    : {};
  const [rows, entities] = await Promise.all([
    prisma.auditLog.findMany({
      where: { AND: [where, cursorWhere] },
      include: { actor: { select: { id: true, name: true, email: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
    }),
    prisma.auditLog.groupBy({ by: ['entity'], _count: { _all: true }, orderBy: { entity: 'asc' } }),
  ]);
  const items = rows.slice(0, query.limit);
  const last = items.at(-1);
  return {
    items: items.map(
      (r): AuditRow => ({
        id: r.id,
        actor: {
          id: r.actorId,
          name: r.actor?.name ?? r.actorLabel ?? 'system',
          email: r.actor?.email ?? (r.actorLabel?.includes('@') ? r.actorLabel : null),
        },
        action: r.action,
        entity: r.entity,
        entityId: r.entityId,
        diff: r.diff ?? null,
        createdAt: r.createdAt.toISOString(),
      }),
    ),
    nextCursor: rows.length > query.limit && last ? encodeCursor({ c: last.createdAt.toISOString(), id: last.id }) : null,
    entities: entities.map((e) => ({ entity: e.entity, count: e._count._all })),
  };
}
