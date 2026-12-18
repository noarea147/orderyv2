/** Reviews seen from the dashboard: list, summary + monthly trend, replies, reports. */
import {
  type Prisma,
  prisma,
  readImageList,
  type Review,
  type ReviewReply,
  type User,
} from '@ordery/db';
import { addDaysToLocalDate, toLocalDate, translate } from '@ordery/shared';
import { notify } from '../notifications';

type ReviewRow = Review & {
  reply: ReviewReply | null;
  user: Pick<User, 'id' | 'name' | 'image'> | null;
  _count?: { reports: number };
};

export function toBizReviewDto(r: ReviewRow) {
  return {
    id: r.id,
    venueId: r.venueId,
    author: r.user
      ? { id: r.user.id, name: r.user.name, avatar: r.user.image ?? null }
      : { id: null, name: 'Deleted user', avatar: null },
    rating: r.rating,
    food: r.foodRating,
    service: r.serviceRating,
    ambiance: r.ambianceRating,
    value: r.valueRating,
    text: r.text,
    photos: readImageList(r.photos),
    visitDate: r.visitDate ? r.visitDate.toISOString().slice(0, 10) : null,
    helpfulCount: r.helpfulCount,
    status: r.status,
    reply: r.reply
      ? { text: r.reply.text, createdAt: r.reply.createdAt, updatedAt: r.reply.updatedAt }
      : null,
    /** The venue already reported this review to Ordery. */
    reportedByVenue: (r._count?.reports ?? 0) > 0,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

export const reviewInclude = {
  reply: true,
  user: { select: { id: true, name: true, image: true } },
  _count: { select: { reports: { where: { byVenue: true } } } },
} satisfies Prisma.ReviewInclude;

function avg(values: (number | null)[]): number | null {
  const v = values.filter((x): x is number => typeof x === 'number');
  if (v.length === 0) return null;
  return Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10;
}

/** Rating summary (visible reviews, as the public sees it) + last 12 months trend + reply stats. */
export async function reviewSummary(venueId: string, at: Date) {
  const reviews = await prisma.review.findMany({
    where: { venueId },
    select: {
      rating: true,
      foodRating: true,
      serviceRating: true,
      ambianceRating: true,
      valueRating: true,
      status: true,
      createdAt: true,
      reply: { select: { createdAt: true } },
    },
  });
  const visible = reviews.filter((r) => r.status === 'visible');
  const distribution: [number, number, number, number, number] = [0, 0, 0, 0, 0];
  for (const r of visible) {
    const i = Math.min(5, Math.max(1, r.rating)) - 1;
    distribution[i] = (distribution[i] ?? 0) + 1;
  }

  // 12 calendar months ending with the current one (Africa/Tunis).
  const months: string[] = [];
  let cursor = toLocalDate(at).slice(0, 7);
  for (let i = 0; i < 12; i += 1) {
    months.unshift(cursor);
    cursor = addDaysToLocalDate(`${cursor}-01`, -1).slice(0, 7);
  }
  const trend = months.map((month) => {
    const inMonth = visible.filter((r) => toLocalDate(r.createdAt).slice(0, 7) === month);
    return { month, count: inMonth.length, avgRating: avg(inMonth.map((r) => r.rating)) };
  });
  const replied = visible.filter((r) => r.reply).length;
  const replyHours = visible
    .filter((r) => r.reply)
    .map((r) => (r.reply!.createdAt.getTime() - r.createdAt.getTime()) / 3_600_000)
    .filter((h) => h >= 0)
    .sort((a, b) => a - b);
  return {
    avgRating: avg(visible.map((r) => r.rating)) ?? 0,
    reviewCount: visible.length,
    distribution,
    subRatings: {
      food: avg(visible.map((r) => r.foodRating)),
      service: avg(visible.map((r) => r.serviceRating)),
      ambiance: avg(visible.map((r) => r.ambianceRating)),
      value: avg(visible.map((r) => r.valueRating)),
    },
    trend,
    replies: {
      replied,
      unreplied: visible.length - replied,
      rate: visible.length ? Math.round((replied / visible.length) * 100) : 0,
      medianHours: replyHours.length
        ? Math.round(replyHours[Math.floor(replyHours.length / 2)]!)
        : null,
    },
    hiddenOrFlagged: reviews.length - visible.length,
  };
}

/** Tells the reviewer the venue answered (in-app + push + email per their preferences). */
export async function notifyReviewReply(reviewId: string): Promise<void> {
  const review = await prisma.review.findUnique({
    where: { id: reviewId },
    select: {
      id: true,
      userId: true,
      user: { select: { locale: true } },
      venue: { select: { name: true, slug: true } },
    },
  });
  if (!review?.userId) return;
  const locale = review.user?.locale;
  const params = { venue: review.venue.name };
  const title = translate(locale, 'notifications.reviewReply', params);
  await notify(
    review.userId,
    'review_reply',
    {
      titleKey: 'notifications.reviewReply',
      params,
      title,
      venueSlug: review.venue.slug,
      reviewId: review.id,
      url: `/v/${review.venue.slug}#reviews`,
    },
    { push: true },
  );
}
