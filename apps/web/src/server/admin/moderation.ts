/**
 * Moderation (spec §10): the queue of reported and auto-flagged reviews (profanity, burst — see
 * public reviews), hide / restore / dismiss reports, and banning users. A banned user cannot sign
 * in (Better Auth admin plugin refuses the session), their sessions are revoked at once, and
 * `route()` treats any leftover token as a guest, so they cannot post anything.
 */
import { prisma, readImageList, type Prisma } from '@ordery/db';
import type { ReviewStatus } from '@ordery/shared';
import type { AuditActor } from '../audit';
import { audit } from '../audit';
import { ApiError } from '../errors';
import { recomputeVenueRating } from '../public/reviews';

export type ModerationFilter = 'open' | 'reported' | 'flagged' | 'hidden' | 'all';

export interface ModerationReview {
  id: string;
  rating: number;
  text: string | null;
  photos: string[];
  status: ReviewStatus;
  moderationNote: string | null;
  createdAt: string;
  updatedAt: string;
  venue: { id: string; name: string; slug: string };
  author: { id: string; name: string; email: string; banned: boolean; reviewCount: number; flaggedCount: number } | null;
  reply: string | null;
  reports: { id: string; reason: string; byVenue: boolean; reporter: string | null; createdAt: string; resolved: boolean }[];
  openReports: number;
}

const INCLUDE = {
  venue: { select: { id: true, name: true, slug: true } },
  user: { select: { id: true, name: true, email: true, banned: true } },
  reply: { select: { text: true } },
  reports: { orderBy: { createdAt: 'desc' }, include: { reporter: { select: { name: true } } } },
} satisfies Prisma.ReviewInclude;

function filterWhere(filter: ModerationFilter): Prisma.ReviewWhereInput {
  const reported: Prisma.ReviewWhereInput = { reports: { some: { resolvedAt: null } } };
  switch (filter) {
    case 'reported':
      return reported;
    case 'flagged':
      return { status: 'flagged' };
    case 'hidden':
      return { status: 'hidden' };
    case 'all':
      return {};
    case 'open':
    default:
      return { OR: [reported, { status: 'flagged' }] };
  }
}

export async function moderationQueue(query: { filter: ModerationFilter; q?: string; cursor?: string; limit: number }) {
  const q = query.q?.trim();
  const where: Prisma.ReviewWhereInput = {
    AND: [
      filterWhere(query.filter),
      q
        ? {
            OR: [
              { text: { contains: q, mode: 'insensitive' } },
              { venue: { name: { contains: q, mode: 'insensitive' } } },
              { user: { email: { contains: q, mode: 'insensitive' } } },
              { user: { name: { contains: q, mode: 'insensitive' } } },
            ],
          }
        : {},
    ],
  };
  const [rows, counts] = await Promise.all([
    prisma.review.findMany({
      where,
      include: INCLUDE,
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    }),
    Promise.all([
      prisma.review.count({ where: filterWhere('open') }),
      prisma.review.count({ where: filterWhere('reported') }),
      prisma.review.count({ where: filterWhere('flagged') }),
      prisma.review.count({ where: filterWhere('hidden') }),
    ]),
  ]);
  const page = rows.slice(0, query.limit);
  const authorIds = [...new Set(page.map((r) => r.userId).filter((id): id is string => id !== null))];
  const [totals, flagged] = await Promise.all([
    prisma.review.groupBy({ by: ['userId'], where: { userId: { in: authorIds } }, _count: { _all: true } }),
    prisma.review.groupBy({ by: ['userId'], where: { userId: { in: authorIds }, status: { not: 'visible' } }, _count: { _all: true } }),
  ]);
  const countOf = (groups: { userId: string | null; _count: { _all: number } }[], id: string) =>
    groups.find((g) => g.userId === id)?._count._all ?? 0;
  return {
    items: page.map((r): ModerationReview => ({
      id: r.id,
      rating: r.rating,
      text: r.text,
      photos: readImageList(r.photos).map((p) => p.thumb),
      status: r.status as ReviewStatus,
      moderationNote: r.moderationNote,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
      venue: r.venue,
      author: r.user
        ? { ...r.user, reviewCount: countOf(totals, r.user.id), flaggedCount: countOf(flagged, r.user.id) }
        : null,
      reply: r.reply?.text ?? null,
      reports: r.reports.map((rep) => ({
        id: rep.id,
        reason: rep.reason,
        byVenue: rep.byVenue,
        reporter: rep.reporter?.name ?? null,
        createdAt: rep.createdAt.toISOString(),
        resolved: rep.resolvedAt !== null,
      })),
      openReports: r.reports.filter((rep) => rep.resolvedAt === null).length,
    })),
    nextCursor: rows.length > query.limit ? (page.at(-1)?.id ?? null) : null,
    counts: { open: counts[0], reported: counts[1], flagged: counts[2], hidden: counts[3] },
  };
}

export async function moderateReview(
  reviewId: string,
  input: { action: 'hide' | 'restore' | 'dismiss_reports'; reason?: string | null },
  options: { actor: AuditActor; now: Date },
): Promise<{ id: string; status: ReviewStatus; resolvedReports: number }> {
  const review = await prisma.review.findUnique({ where: { id: reviewId } });
  if (!review) throw new ApiError('NOT_FOUND', 'Review not found');
  const reason = input.reason?.trim() || null;
  const result = await prisma.$transaction(async (tx) => {
    let status = review.status as ReviewStatus;
    if (input.action === 'hide') {
      status = 'hidden';
      await tx.review.update({ where: { id: review.id }, data: { status, moderationNote: reason ?? review.moderationNote ?? 'moderator' } });
    } else if (input.action === 'restore') {
      status = 'visible';
      await tx.review.update({ where: { id: review.id }, data: { status, moderationNote: null } });
    }
    const resolved = await tx.reviewReport.updateMany({
      where: { reviewId: review.id, resolvedAt: null },
      data: { resolvedAt: options.now },
    });
    if (status !== review.status) await recomputeVenueRating(review.venueId, tx);
    return { id: review.id, status, resolvedReports: resolved.count };
  });
  await audit(options.actor, `review.${input.action}`, 'review', review.id, {
    status: { from: review.status, to: result.status },
    reason,
    resolvedReports: result.resolvedReports,
  });
  return result;
}

/** Ban / unban. Banning revokes every session; `hideReviews` also hides the user's visible reviews. */
export async function setUserBan(
  userId: string,
  input: { banned: boolean; reason?: string | null; hideReviews?: boolean },
  options: { actor: AuditActor; actorUserId: string | null; now: Date },
): Promise<{ id: string; banned: boolean; hiddenReviews: number; revokedSessions: number }> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new ApiError('NOT_FOUND', 'User not found');
  if (input.banned && options.actorUserId === userId) {
    throw new ApiError('CONFLICT', 'You cannot ban yourself', { details: { reason: 'self' } });
  }
  if (input.banned && user.role === 'admin') {
    throw new ApiError('CONFLICT', 'Remove the admin role before banning this account', { details: { reason: 'is_admin' } });
  }
  let hiddenReviews = 0;
  let revokedSessions = 0;
  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: userId },
      data: input.banned
        ? { banned: true, banReason: input.reason?.trim() || 'moderation', banExpires: null }
        : { banned: false, banReason: null, banExpires: null },
    });
    if (input.banned) {
      revokedSessions = (await tx.session.deleteMany({ where: { userId } })).count;
      if (input.hideReviews) {
        const visible = await tx.review.findMany({ where: { userId, status: { not: 'hidden' } }, select: { id: true, venueId: true } });
        if (visible.length > 0) {
          await tx.review.updateMany({
            where: { id: { in: visible.map((r) => r.id) } },
            data: { status: 'hidden', moderationNote: 'banned_user' },
          });
          await tx.reviewReport.updateMany({ where: { reviewId: { in: visible.map((r) => r.id) }, resolvedAt: null }, data: { resolvedAt: options.now } });
          for (const venueId of new Set(visible.map((r) => r.venueId))) await recomputeVenueRating(venueId, tx);
          hiddenReviews = visible.length;
        }
      }
    }
  });
  await audit(options.actor, input.banned ? 'user.ban' : 'user.unban', 'user', userId, {
    reason: input.reason ?? null,
    hiddenReviews,
    revokedSessions,
  });
  return { id: userId, banned: input.banned, hiddenReviews, revokedSessions };
}
