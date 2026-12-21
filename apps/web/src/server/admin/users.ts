/**
 * Admin users: search, detail, role changes and the GDPR-style export / delete (the same logic as
 * the self-service `GET /me/export` and `DELETE /me`: reviews are anonymized, orders keep totals).
 */
import { isPhoneEmail } from '@/server/auth/phone-email';
import { prisma, type Prisma } from '@ordery/db';
import type { UserRole } from '@ordery/shared';
import type { AuditActor } from '../audit';
import { audit } from '../audit';
import { ApiError } from '../errors';
import { decodeCursor, encodeCursor } from '../pagination';
import { deleteAccount, exportAccount } from '../public/account';

export interface AdminUserRow {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  role: UserRole;
  locale: string;
  banned: boolean;
  banReason: string | null;
  emailVerified: boolean;
  avatar: string | null;
  createdAt: string;
  businesses: { id: string; displayName: string }[];
  staffRoles: number;
  reviews: number;
  orders: number;
}

const SELECT = {
  id: true,
  name: true,
  email: true,
  phoneNumber: true,
  role: true,
  locale: true,
  banned: true,
  banReason: true,
  emailVerified: true,
  image: true,
  createdAt: true,
  businesses: { select: { id: true, displayName: true } },
  _count: { select: { staffRoles: true, reviews: true, orders: true } },
} satisfies Prisma.UserSelect;

type Row = Prisma.UserGetPayload<{ select: typeof SELECT }>;

/** Phone-only accounts get a synthetic address; never show it as an email. */
const realEmail = (email: string) => (isPhoneEmail(email) ? null : email);

function toRow(u: Row): AdminUserRow {
  return {
    id: u.id,
    name: u.name,
    email: realEmail(u.email),
    phone: u.phoneNumber,
    role: u.role === 'admin' ? 'admin' : 'customer',
    locale: u.locale,
    banned: u.banned,
    banReason: u.banReason,
    emailVerified: u.emailVerified,
    avatar: u.image,
    createdAt: u.createdAt.toISOString(),
    businesses: u.businesses,
    staffRoles: u._count.staffRoles,
    reviews: u._count.reviews,
    orders: u._count.orders,
  };
}

export async function listAdminUsers(query: {
  q?: string;
  role?: UserRole;
  banned?: boolean;
  kind?: 'owner' | 'staff' | 'customer';
  cursor?: string;
  limit: number;
}) {
  const q = query.q?.trim();
  const digits = q?.replace(/\D/g, '') ?? '';
  const where: Prisma.UserWhereInput = {
    NOT: { email: { endsWith: '@pending.ordery.invalid' } },
    ...(query.role ? { role: query.role } : {}),
    ...(query.banned !== undefined ? { banned: query.banned } : {}),
    ...(query.kind === 'owner' ? { businesses: { some: {} } } : {}),
    ...(query.kind === 'staff' ? { staffRoles: { some: {} } } : {}),
    ...(query.kind === 'customer' ? { businesses: { none: {} }, staffRoles: { none: {} }, role: 'customer' } : {}),
    ...(q
      ? {
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { email: { contains: q, mode: 'insensitive' } },
            ...(digits.length >= 3 ? [{ phoneNumber: { contains: digits } }] : []),
            { id: q },
          ],
        }
      : {}),
  };
  const after = query.cursor ? decodeCursor<{ c: string; id: string }>(query.cursor) : null;
  const cursorWhere: Prisma.UserWhereInput = after
    ? { OR: [{ createdAt: { lt: new Date(after.c) } }, { createdAt: new Date(after.c), id: { lt: after.id } }] }
    : {};
  const [rows, total] = await Promise.all([
    prisma.user.findMany({
      where: { AND: [where, cursorWhere] },
      select: SELECT,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
    }),
    prisma.user.count({ where }),
  ]);
  const items = rows.slice(0, query.limit);
  const last = items.at(-1);
  return {
    items: items.map(toRow),
    nextCursor: rows.length > query.limit && last ? encodeCursor({ c: last.createdAt.toISOString(), id: last.id }) : null,
    total,
  };
}

export interface AdminUserDetail extends AdminUserRow {
  staff: { venueId: string; venueName: string; role: string }[];
  lastSessionAt: string | null;
  activeSessions: number;
  signInMethods: string[];
  recentReviews: { id: string; venueName: string; rating: number; status: string; createdAt: string }[];
  recentAudit: { id: string; action: string; entity: string; entityId: string; createdAt: string }[];
}

export async function adminUserDetail(userId: string, now: Date): Promise<AdminUserDetail> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      ...SELECT,
      staffRoles: { select: { role: true, venue: { select: { id: true, name: true } } } },
      sessions: { select: { createdAt: true, expiresAt: true }, orderBy: { createdAt: 'desc' } },
      accounts: { select: { providerId: true } },
      reviews: {
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: { id: true, rating: true, status: true, createdAt: true, venue: { select: { name: true } } },
      },
    },
  });
  if (!user) throw new ApiError('NOT_FOUND', 'User not found');
  const auditRows = await prisma.auditLog.findMany({
    where: { OR: [{ actorId: userId }, { entity: 'user', entityId: userId }] },
    orderBy: { createdAt: 'desc' },
    take: 15,
  });
  return {
    ...toRow(user),
    staff: user.staffRoles.map((s) => ({ venueId: s.venue.id, venueName: s.venue.name, role: s.role })),
    lastSessionAt: user.sessions[0]?.createdAt.toISOString() ?? null,
    activeSessions: user.sessions.filter((s) => s.expiresAt > now).length,
    signInMethods: [...new Set(user.accounts.map((a) => a.providerId))],
    recentReviews: user.reviews.map((r) => ({
      id: r.id,
      venueName: r.venue.name,
      rating: r.rating,
      status: r.status,
      createdAt: r.createdAt.toISOString(),
    })),
    recentAudit: auditRows.map((a) => ({
      id: a.id,
      action: a.action,
      entity: a.entity,
      entityId: a.entityId,
      createdAt: a.createdAt.toISOString(),
    })),
  };
}

export async function setUserRole(
  userId: string,
  role: UserRole,
  options: { actor: AuditActor; actorUserId: string | null },
): Promise<AdminUserRow> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true, banned: true } });
  if (!user) throw new ApiError('NOT_FOUND', 'User not found');
  if (user.role === role) return toRow(await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: SELECT }));
  if (role !== 'admin' && userId === options.actorUserId) {
    throw new ApiError('CONFLICT', 'You cannot remove your own admin role', { details: { reason: 'self' } });
  }
  if (role === 'admin' && user.banned) {
    throw new ApiError('CONFLICT', 'Unban the account before making it an admin', { details: { reason: 'banned' } });
  }
  if (user.role === 'admin' && role !== 'admin') {
    const admins = await prisma.user.count({ where: { role: 'admin' } });
    if (admins <= 1) throw new ApiError('CONFLICT', 'The platform needs at least one admin', { details: { reason: 'last_admin' } });
  }
  const updated = await prisma.user.update({ where: { id: userId }, data: { role }, select: SELECT });
  await audit(options.actor, 'user.set_role', 'user', userId, { role: { from: user.role, to: role } });
  return toRow(updated);
}

export async function adminExportUser(userId: string, options: { actor: AuditActor; now: Date }) {
  const data = await exportAccount(userId, options.now);
  await audit(options.actor, 'user.export', 'user', userId, { at: options.now.toISOString() });
  return data;
}

export async function adminDeleteUser(
  userId: string,
  options: { actor: AuditActor; actorUserId: string | null; now: Date },
): Promise<{ deleted: true }> {
  if (userId === options.actorUserId) {
    throw new ApiError('CONFLICT', 'You cannot delete your own account here', { details: { reason: 'self' } });
  }
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, email: true } });
  if (!user) throw new ApiError('NOT_FOUND', 'User not found');
  if (user.role === 'admin') {
    throw new ApiError('CONFLICT', 'Remove the admin role before deleting this account', { details: { reason: 'is_admin' } });
  }
  const result = await deleteAccount(userId, options.now);
  await audit(options.actor, 'user.admin_delete', 'user', userId, { at: options.now.toISOString() });
  return result;
}
