import { prisma, type Prisma } from '@ordery/db';
import type { AuthContext, AuthUser } from './auth/context';
import { log } from './logger';

export type AuditActor = AuthContext | AuthUser | { id: string | null; label: string } | null;

function resolveActor(actor: AuditActor): { id: string | null; label: string } {
  if (!actor) return { id: null, label: 'system' };
  if ('actor' in actor) {
    return actor.user ? { id: actor.user.id, label: actor.user.email } : { id: null, label: 'guest' };
  }
  if ('email' in actor) return { id: actor.id, label: actor.email };
  return actor;
}

/** Keeps only what JSON can hold (dates → ISO strings, undefined dropped). */
function toJson(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined || value === null) return undefined;
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

/**
 * Writes an `AuditLog` row for an owner / staff / admin action (spec §5, §10). Never throws: a
 * failed audit write is logged and must not break the action itself.
 *
 *   await audit(ctx.auth, 'venue.verify', 'venue', venue.id, { verified: { from: false, to: true } });
 *
 * @param action dotted verb, e.g. `menu_item.price_update`, `review.hide`, `boost.refund`
 * @param diff   small JSON: changed fields `{ field: { from, to } }` or any useful context
 * @param db     pass the transaction client to write atomically with the change
 */
export async function audit(
  actor: AuditActor,
  action: string,
  entity: string,
  entityId: string,
  diff?: unknown,
  db: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<void> {
  const who = resolveActor(actor);
  try {
    await db.auditLog.create({
      data: { actorId: who.id, actorLabel: who.label, action, entity, entityId, diff: toJson(diff) },
    });
  } catch (error) {
    log().error({ err: error, action, entity, entityId }, 'audit log write failed');
  }
}

/** `{ field: { from, to } }` for the keys of `after` whose value differs from `before`. */
export function diffOf<T extends Record<string, unknown>>(
  before: Partial<T>,
  after: Partial<T>,
): Record<string, { from: unknown; to: unknown }> {
  const out: Record<string, { from: unknown; to: unknown }> = {};
  for (const key of Object.keys(after)) {
    const from = before[key];
    const to = after[key];
    if (to === undefined) continue;
    if (JSON.stringify(from) !== JSON.stringify(to)) out[key] = { from: from ?? null, to };
  }
  return out;
}
