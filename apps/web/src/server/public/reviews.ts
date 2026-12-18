/**
 * Reviews: public list + summary, and the customer's own review (one per venue).
 *
 * Rules: rating 1–5 + optional sub-ratings, ≤ 5 photos uploaded through `/uploads`, profanity →
 * `flagged` (hidden until an admin restores it), more than 3 reviews from one account in
 * 10 minutes → `flagged` (`burst`). The venue's `avgRating` / `reviewCount` (visible reviews only)
 * are recomputed in the same transaction as every change.
 */
import { prisma, readImageList, type Prisma, type ReviewStatus } from '@ordery/db';
import {
  REVIEW_BURST_LIMIT,
  REVIEW_BURST_WINDOW_MINUTES,
  containsProfanity,
  toLocalDate,
  translate,
  type ImageVariants,
  type Locale,
  type ReviewDto,
  type ReviewListQuery,
  type ReviewSummary,
  type ReviewUpsertInput,
} from '@ordery/shared';
import type { AuthContext } from '../auth/context';
import { ApiError } from '../errors';
import { log } from '../logger';
import { notifyMany, venueRecipients } from '../notifications';
import { decodeOffset, encodeCursor } from '../pagination';
import { assertOwnImages, venueMemberIds } from '../uploads';

/** Open reports from distinct users that put a review back in moderation. */
export const REPORTS_BEFORE_FLAG = 3;
/**
 * Every report lands in the moderation queue, but only reports from established accounts count
 * towards holding a review automatically: a verified email or phone, and an account at least this
 * old. Accounts created to report (sign-up needs no verification) cannot take a review down.
 */
export const REPORTER_MIN_ACCOUNT_AGE_DAYS = 7;

const REVIEW_INCLUDE = {
  user: { select: { id: true, name: true, image: true } },
  reply: { select: { text: true, createdAt: true, updatedAt: true } },
} satisfies Prisma.ReviewInclude;

type ReviewRow = Prisma.ReviewGetPayload<{ include: typeof REVIEW_INCLUDE }>;

export function toReviewDto(row: ReviewRow, locale: Locale, viewerId?: string | null): ReviewDto {
  return {
    id: row.id,
    venueId: row.venueId,
    author: row.user
      ? { id: row.user.id, name: shortName(row.user.name), avatar: row.user.image }
      : { id: null, name: translate(locale, 'review.deletedUser'), avatar: null },
    rating: row.rating,
    food: row.foodRating,
    service: row.serviceRating,
    ambiance: row.ambianceRating,
    value: row.valueRating,
    text: row.text,
    photos: readImageList(row.photos),
    visitDate: row.visitDate ? row.visitDate.toISOString().slice(0, 10) : null,
    helpfulCount: row.helpfulCount,
    status: row.status,
    reply: row.reply
      ? {
          text: row.reply.text,
          createdAt: row.reply.createdAt.toISOString(),
          updatedAt: row.reply.updatedAt.toISOString(),
        }
      : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    ...(viewerId ? { mine: row.userId === viewerId } : {}),
  };
}

/** "Amira Ben Salah" → "Amira B." (privacy on public pages). */
export function shortName(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length < 2) return parts[0] ?? '';
  const last = parts[parts.length - 1] ?? '';
  return `${parts[0]} ${last.charAt(0).toUpperCase()}.`;
}

export async function reviewSummary(venueId: string): Promise<ReviewSummary> {
  const [byRating, agg] = await Promise.all([
    prisma.review.groupBy({
      by: ['rating'],
      where: { venueId, status: 'visible' },
      _count: { _all: true },
    }),
    prisma.review.aggregate({
      where: { venueId, status: 'visible' },
      _avg: {
        rating: true,
        foodRating: true,
        serviceRating: true,
        ambianceRating: true,
        valueRating: true,
      },
      _count: { _all: true },
    }),
  ]);
  const distribution: ReviewSummary['distribution'] = [0, 0, 0, 0, 0];
  for (const g of byRating)
    if (g.rating >= 1 && g.rating <= 5) distribution[g.rating - 1] = g._count._all;
  const round = (v: number | null) => (v == null ? null : Math.round(v * 10) / 10);
  return {
    avgRating: round(agg._avg.rating) ?? 0,
    reviewCount: agg._count._all,
    distribution,
    subRatings: {
      food: round(agg._avg.foodRating),
      service: round(agg._avg.serviceRating),
      ambiance: round(agg._avg.ambianceRating),
      value: round(agg._avg.valueRating),
    },
  };
}

export async function listVenueReviews(
  venueId: string,
  query: ReviewListQuery,
  opts: { locale: Locale; viewerId: string | null; withSummary: boolean },
) {
  const offset = decodeOffset(query.cursor);
  const where: Prisma.ReviewWhereInput = {
    venueId,
    status: 'visible',
    ...(query.rating ? { rating: query.rating } : {}),
    ...(query.withPhotos ? { NOT: { photos: { equals: [] } } } : {}),
  };
  const orderBy: Prisma.ReviewOrderByWithRelationInput[] =
    query.sort === 'helpful'
      ? [{ helpfulCount: 'desc' }, { createdAt: 'desc' }]
      : query.sort === 'rating_high'
        ? [{ rating: 'desc' }, { createdAt: 'desc' }]
        : query.sort === 'rating_low'
          ? [{ rating: 'asc' }, { createdAt: 'desc' }]
          : [{ createdAt: 'desc' }];
  const [rows, summary, mine] = await Promise.all([
    prisma.review.findMany({
      where,
      orderBy: [...orderBy, { id: 'asc' }],
      skip: offset,
      take: query.limit + 1,
      include: REVIEW_INCLUDE,
    }),
    opts.withSummary ? reviewSummary(venueId) : Promise.resolve(null),
    opts.viewerId
      ? prisma.review.findUnique({
          where: { venueId_userId: { venueId, userId: opts.viewerId } },
          include: REVIEW_INCLUDE,
        })
      : Promise.resolve(null),
  ]);
  const hasMore = rows.length > query.limit;
  const items = rows.slice(0, query.limit);
  const helpfulIds = opts.viewerId
    ? new Set(
        (
          await prisma.reviewHelpful.findMany({
            where: { userId: opts.viewerId, reviewId: { in: items.map((r) => r.id) } },
            select: { reviewId: true },
          })
        ).map((h) => h.reviewId),
      )
    : null;
  return {
    summary,
    /** The viewer's own review whatever its status (flagged ones are only visible to their author). */
    myReview: mine ? toReviewDto(mine, opts.locale, opts.viewerId) : null,
    items: items.map((r) => ({
      ...toReviewDto(r, opts.locale, opts.viewerId),
      ...(helpfulIds ? { markedHelpful: helpfulIds.has(r.id) } : {}),
    })),
    nextCursor: hasMore ? encodeCursor({ o: offset + query.limit }) : null,
  };
}

/** Recomputes `avgRating` / `reviewCount` from visible reviews (call inside the writing transaction). */
export async function recomputeVenueRating(
  venueId: string,
  db: Prisma.TransactionClient | typeof prisma = prisma,
) {
  const agg = await db.review.aggregate({
    where: { venueId, status: 'visible' },
    _avg: { rating: true },
    _count: { _all: true },
  });
  await db.venue.update({
    where: { id: venueId },
    data: {
      avgRating: Math.round((agg._avg.rating ?? 0) * 100) / 100,
      reviewCount: agg._count._all,
    },
  });
}

/** Review photos must be the caller's own uploads (photos already on the review may stay). */
function assertUploadedPhotos(userId: string, photos: ImageVariants[], keep: ImageVariants[] = []) {
  return assertOwnImages(photos, { userId, previous: keep, field: 'photos', reason: 'photo_not_uploaded' });
}

function moderation(text: string | null | undefined): {
  status: ReviewStatus;
  note: string | null;
} {
  if (text && containsProfanity(text)) return { status: 'flagged', note: 'profanity' };
  return { status: 'visible', note: null };
}

export interface ReviewWriteResult {
  review: ReviewDto;
  /** `profanity` / `burst` when the review is held for moderation (show `review.underReview`). */
  moderation: 'profanity' | 'burst' | null;
}

function reviewData(input: ReviewUpsertInput) {
  return {
    rating: input.rating,
    foodRating: input.food ?? null,
    serviceRating: input.service ?? null,
    ambianceRating: input.ambiance ?? null,
    valueRating: input.value ?? null,
    text: input.text?.trim() ? input.text.trim() : null,
    photos: input.photos as unknown as Prisma.InputJsonValue,
    visitDate: input.visitDate ? new Date(`${input.visitDate}T00:00:00.000Z`) : null,
  };
}

/** A visit cannot be after today — today in Africa/Tunis, not in UTC (00:00–01:00 local). */
export function assertVisitDateNotFuture(visitDate: string | null | undefined, now: Date): void {
  if (visitDate && visitDate > toLocalDate(now)) {
    throw new ApiError('VALIDATION_ERROR', 'Visit date is in the future', {
      details: { fieldErrors: { visitDate: ['future_date'] } },
    });
  }
}

export async function createReview(
  auth: AuthContext,
  venueId: string,
  input: ReviewUpsertInput,
  opts: { now: Date; locale: Locale },
): Promise<ReviewWriteResult> {
  const user = auth.user!;
  const venue = await prisma.venue.findUnique({
    where: { id: venueId },
    select: { id: true, name: true, slug: true, status: true, businessId: true },
  });
  if (!venue || venue.status !== 'published') throw new ApiError('NOT_FOUND', 'Venue not found');
  if (
    auth.memberships.venues.some((v) => v.id === venue.id) ||
    auth.memberships.businesses.some((b) => b.id === venue.businessId)
  ) {
    throw new ApiError('FORBIDDEN', 'You cannot review a venue you manage');
  }
  assertVisitDateNotFuture(input.visitDate, opts.now);
  await assertUploadedPhotos(user.id, input.photos);
  const existing = await prisma.review.findUnique({
    where: { venueId_userId: { venueId, userId: user.id } },
    select: { id: true },
  });
  if (existing) {
    throw new ApiError('CONFLICT', 'You already reviewed this venue — edit your review instead', {
      details: { reviewId: existing.id },
    });
  }
  const since = new Date(opts.now.getTime() - REVIEW_BURST_WINDOW_MINUTES * 60_000);
  const recent = await prisma.review.count({
    where: { userId: user.id, createdAt: { gte: since } },
  });
  let mod = moderation(input.text);
  if (mod.status === 'visible' && recent >= REVIEW_BURST_LIMIT)
    mod = { status: 'flagged', note: 'burst' };

  const row = await prisma.$transaction(async (tx) => {
    const created = await tx.review.create({
      data: {
        ...reviewData(input),
        venueId,
        userId: user.id,
        status: mod.status,
        moderationNote: mod.note,
        createdAt: opts.now,
        updatedAt: opts.now,
      },
      include: REVIEW_INCLUDE,
    });
    await recomputeVenueRating(venueId, tx);
    return created;
  });

  if (row.status === 'visible') {
    void venueRecipients(venueId)
      .then((ids) =>
        notifyMany(ids, 'review_new', {
          titleKey: 'notifications.reviewNew',
          params: { venue: venue.name, rating: row.rating },
          title: translate('fr', 'notifications.reviewNew', {
            venue: venue.name,
            rating: row.rating,
          }),
          body: row.text ? row.text.slice(0, 140) : undefined,
          venueSlug: venue.slug,
          reviewId: row.id,
          url: `/dashboard/reviews?review=${row.id}`,
        }),
      )
      .catch((err: unknown) => log().warn({ err }, 'review_new notification failed'));
  }
  return {
    review: toReviewDto(row, opts.locale, user.id),
    moderation: mod.note as ReviewWriteResult['moderation'],
  };
}

async function ownReview(auth: AuthContext, reviewId: string) {
  const row = await prisma.review.findUnique({ where: { id: reviewId }, include: REVIEW_INCLUDE });
  if (!row || row.userId !== auth.user?.id) throw new ApiError('NOT_FOUND', 'Review not found');
  return row;
}

export async function updateReview(
  auth: AuthContext,
  reviewId: string,
  input: ReviewUpsertInput,
  opts: { now: Date; locale: Locale },
): Promise<ReviewWriteResult> {
  const current = await ownReview(auth, reviewId);
  assertVisitDateNotFuture(input.visitDate, opts.now);
  await assertUploadedPhotos(current.userId ?? '', input.photos, readImageList(current.photos));
  // Hidden by a moderator stays hidden; burst flags stay until reviewed; profanity is re-checked.
  let status: ReviewStatus = current.status;
  let note = current.moderationNote;
  const mod = moderation(input.text);
  if (mod.status === 'flagged') {
    status = 'flagged';
    note = 'profanity';
  } else if (current.status === 'flagged' && current.moderationNote === 'profanity') {
    status = 'visible';
    note = null;
  }
  const row = await prisma.$transaction(async (tx) => {
    const updated = await tx.review.update({
      where: { id: reviewId },
      data: { ...reviewData(input), status, moderationNote: note, updatedAt: opts.now },
      include: REVIEW_INCLUDE,
    });
    await recomputeVenueRating(current.venueId, tx);
    return updated;
  });
  return {
    review: toReviewDto(row, opts.locale, auth.user!.id),
    moderation:
      row.status === 'flagged'
        ? ((row.moderationNote === 'burst' ? 'burst' : 'profanity') as 'burst' | 'profanity')
        : null,
  };
}

export async function deleteReview(auth: AuthContext, reviewId: string): Promise<void> {
  const current = await ownReview(auth, reviewId);
  await prisma.$transaction(async (tx) => {
    await tx.review.delete({ where: { id: reviewId } });
    await recomputeVenueRating(current.venueId, tx);
  });
}

export async function getReview(
  reviewId: string,
  auth: AuthContext | null,
  locale: Locale,
): Promise<ReviewDto> {
  const row = await prisma.review.findUnique({
    where: { id: reviewId },
    include: { ...REVIEW_INCLUDE, venue: { select: { status: true } } },
  });
  const viewerId = auth?.user?.id ?? null;
  const visible = row && row.venue.status === 'published' && row.status === 'visible';
  if (!row || (!visible && row.userId !== viewerId && !auth?.isAdmin)) {
    throw new ApiError('NOT_FOUND', 'Review not found');
  }
  return toReviewDto(row, locale, viewerId);
}

async function visibleReview(reviewId: string) {
  const row = await prisma.review.findUnique({
    where: { id: reviewId },
    select: {
      id: true,
      userId: true,
      status: true,
      venueId: true,
      venue: { select: { status: true } },
    },
  });
  if (!row || row.status !== 'visible' || row.venue.status !== 'published') {
    throw new ApiError('NOT_FOUND', 'Review not found');
  }
  return row;
}

export async function setHelpful(auth: AuthContext, reviewId: string, helpful: boolean) {
  const userId = auth.user!.id;
  const review = await visibleReview(reviewId);
  if (review.userId === userId)
    throw new ApiError('FORBIDDEN', 'You cannot vote on your own review');
  return prisma.$transaction(async (tx) => {
    if (helpful) {
      await tx.reviewHelpful.upsert({
        where: { reviewId_userId: { reviewId, userId } },
        create: { reviewId, userId },
        update: {},
      });
    } else {
      await tx.reviewHelpful.deleteMany({ where: { reviewId, userId } });
    }
    const count = await tx.reviewHelpful.count({ where: { reviewId } });
    await tx.review.update({ where: { id: reviewId }, data: { helpfulCount: count } });
    return { reviewId, helpful, helpfulCount: count };
  });
}

export async function reportReview(auth: AuthContext, reviewId: string, reason: string, now: Date) {
  const userId = auth.user!.id;
  const review = await visibleReview(reviewId);
  if (review.userId === userId)
    throw new ApiError('FORBIDDEN', 'You cannot report your own review');
  await prisma.reviewReport.upsert({
    where: { reviewId_reporterId: { reviewId, reporterId: userId } },
    create: { reviewId, reporterId: userId, reason, createdAt: now },
    // A report a moderator already handled is not re-opened by the same person.
    update: { reason },
  });
  const team = await venueMemberIds(review.venueId);
  const open = await prisma.reviewReport.count({
    where: {
      reviewId,
      resolvedAt: null,
      byVenue: false,
      reporter: {
        id: { notIn: team },
        banned: false,
        OR: [{ emailVerified: true }, { phoneNumberVerified: true }],
        createdAt: { lte: new Date(now.getTime() - REPORTER_MIN_ACCOUNT_AGE_DAYS * 86_400_000) },
      },
    },
  });
  let flagged = false;
  if (open >= REPORTS_BEFORE_FLAG) {
    await prisma.$transaction(async (tx) => {
      const res = await tx.review.updateMany({
        where: { id: reviewId, status: 'visible' },
        data: { status: 'flagged', moderationNote: 'reports' },
      });
      if (res.count > 0) await recomputeVenueRating(review.venueId, tx);
    });
    flagged = true;
  }
  return { reported: true, flagged };
}

export async function listMyReviews(
  userId: string,
  query: { cursor?: string; limit: number },
  locale: Locale,
) {
  const offset = decodeOffset(query.cursor);
  const rows = await prisma.review.findMany({
    where: { userId },
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    skip: offset,
    take: query.limit + 1,
    include: {
      ...REVIEW_INCLUDE,
      venue: { select: { id: true, slug: true, name: true, logo: true } },
    },
  });
  const hasMore = rows.length > query.limit;
  return {
    items: rows.slice(0, query.limit).map((r) => ({
      ...toReviewDto(r, locale, userId),
      venue: { id: r.venue.id, slug: r.venue.slug, name: r.venue.name },
    })),
    nextCursor: hasMore ? encodeCursor({ o: offset + query.limit }) : null,
  };
}
