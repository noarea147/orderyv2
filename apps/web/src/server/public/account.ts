/**
 * Account deletion (`DELETE /me`) and personal-data export (`GET /me/export`).
 *
 * Deletion removes the user row and everything personal that hangs off it (sessions, accounts,
 * push tokens, favorites, follows, notifications, helpful votes, staff roles); reviews stay
 * published but anonymized ("Deleted user"); orders keep their totals for the venue's books but
 * lose every link to the person (user id, guest name, guest phone).
 */
import { prisma, readImageList, readOrderOptions } from '@tawla/db';
import { audit } from '../audit';
import { ApiError } from '../errors';
import { log } from '../logger';
import { getStorage, keyFromUrl } from '../storage';

/**
 * Best-effort removal of an avatar we host: `User.image` holds one rendition URL
 * (`avatar/<yyyy>/<mm>/<id>-<size>.webp`), so its three sibling renditions are deleted.
 * External pictures (Google) and files outside `avatar/` are left alone.
 */
async function deleteAvatarFiles(url: string | null | undefined): Promise<void> {
  if (!url) return;
  const key = keyFromUrl(url);
  const match = key ? /^(avatar\/.+-)(?:thumb|card|full)\.webp$/.exec(key) : null;
  if (!match) return;
  const storage = getStorage();
  for (const size of ['thumb', 'card', 'full']) {
    const variant = `${match[1]}${size}.webp`;
    try {
      await storage.delete(variant);
    } catch (err) {
      log().warn({ err, key: variant }, 'avatar delete failed');
    }
  }
}

export async function deleteAccount(userId: string, now: Date): Promise<{ deleted: true }> {
  const owned = await prisma.business.count({ where: { ownerId: userId } });
  if (owned > 0) {
    throw new ApiError(
      'CONFLICT',
      'Delete or transfer your business before deleting your account',
      {
        details: { reason: 'owns_business', messageKey: 'publicApi.accountHasBusiness' },
      },
    );
  }
  const [user, follows, helpfuls] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { email: true, phoneNumber: true, image: true } }),
    prisma.follow.findMany({ where: { userId }, select: { venueId: true } }),
    prisma.reviewHelpful.findMany({ where: { userId }, select: { reviewId: true } }),
  ]);
  await prisma.$transaction(async (tx) => {
    // Orders: keep for the venue's history, without personal data.
    await tx.order.updateMany({
      where: { userId },
      data: { userId: null, guestName: null, guestPhone: null },
    });
    // Reviews survive account deletion, anonymized.
    await tx.review.updateMany({ where: { userId }, data: { userId: null } });
    await tx.reviewReport.updateMany({ where: { reporterId: userId }, data: { reporterId: null } });
    for (const f of follows) {
      await tx.venue.updateMany({
        where: { id: f.venueId, followerCount: { gt: 0 } },
        data: { followerCount: { decrement: 1 } },
      });
    }
    // Cascades: sessions, accounts, push tokens, favorites, follows, notifications, helpful votes, staff roles.
    await tx.user.delete({ where: { id: userId } });
    for (const h of helpfuls) {
      const count = await tx.reviewHelpful.count({ where: { reviewId: h.reviewId } });
      await tx.review.updateMany({ where: { id: h.reviewId }, data: { helpfulCount: count } });
    }
    // Pending OTP / reset tokens addressed to the person.
    const identifiers = [user?.email, user?.phoneNumber].filter((v): v is string => Boolean(v));
    if (identifiers.length > 0) {
      await tx.verification.deleteMany({
        where: { OR: identifiers.map((id) => ({ identifier: { contains: id } })) },
      });
    }
  });
  await deleteAvatarFiles(user?.image);
  // The user row is gone: log without an actor id (the FK would fail), keep the id as the entity.
  await audit({ id: null, label: 'self-service' }, 'account.delete', 'user', userId, {
    at: now.toISOString(),
  });
  return { deleted: true };
}

export async function exportAccount(userId: string, now: Date) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      reviews: { include: { venue: { select: { slug: true, name: true } }, reply: true } },
      favorites: { include: { venue: { select: { slug: true, name: true } } } },
      follows: { include: { venue: { select: { slug: true, name: true } } } },
      orders: {
        include: { venue: { select: { slug: true, name: true } }, items: true },
        orderBy: { createdAt: 'desc' },
      },
      notifications: { orderBy: { createdAt: 'desc' } },
      pushTokens: true,
      sessions: { select: { createdAt: true, expiresAt: true, ipAddress: true, userAgent: true } },
      accounts: { select: { providerId: true, createdAt: true } },
      staffRoles: { include: { venue: { select: { slug: true, name: true } } } },
      businesses: { select: { id: true, displayName: true, legalName: true, createdAt: true } },
      reviewReports: { select: { reviewId: true, reason: true, createdAt: true } },
      reviewHelpfuls: { select: { reviewId: true, createdAt: true } },
    },
  });
  if (!user) throw new ApiError('NOT_FOUND', 'User not found');
  return {
    exportedAt: now.toISOString(),
    format: 'tawla-account-export/1',
    profile: {
      id: user.id,
      name: user.name,
      email: user.email.endsWith('@phone.tawla.local') ? null : user.email,
      emailVerified: user.emailVerified,
      phone: user.phoneNumber,
      phoneVerified: user.phoneNumberVerified,
      avatar: user.image,
      locale: user.locale,
      role: user.role,
      notificationPrefs: user.notificationPrefs ?? {},
      createdAt: user.createdAt.toISOString(),
    },
    signInMethods: user.accounts.map((a) => ({
      provider: a.providerId,
      since: a.createdAt.toISOString(),
    })),
    sessions: user.sessions.map((s) => ({
      createdAt: s.createdAt.toISOString(),
      expiresAt: s.expiresAt.toISOString(),
      ipAddress: s.ipAddress,
      userAgent: s.userAgent,
    })),
    reviews: user.reviews.map((r) => ({
      id: r.id,
      venue: r.venue,
      rating: r.rating,
      subRatings: {
        food: r.foodRating,
        service: r.serviceRating,
        ambiance: r.ambianceRating,
        value: r.valueRating,
      },
      text: r.text,
      photos: readImageList(r.photos).map((p) => p.full),
      visitDate: r.visitDate ? r.visitDate.toISOString().slice(0, 10) : null,
      status: r.status,
      ownerReply: r.reply?.text ?? null,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    })),
    favorites: user.favorites.map((f) => ({ venue: f.venue, since: f.createdAt.toISOString() })),
    follows: user.follows.map((f) => ({ venue: f.venue, since: f.createdAt.toISOString() })),
    orders: user.orders.map((o) => ({
      id: o.id,
      number: o.number,
      venue: o.venue,
      type: o.type,
      status: o.status,
      totalMillimes: o.totalMillimes,
      paymentMethod: o.paymentMethod,
      paymentStatus: o.paymentStatus,
      note: o.note,
      createdAt: o.createdAt.toISOString(),
      items: o.items.map((i) => ({
        name: i.nameSnapshot,
        qty: i.qty,
        unitMillimes: i.unitMillimes,
        options: readOrderOptions(i.options),
        note: i.note,
      })),
    })),
    notifications: user.notifications.map((n) => ({
      type: n.type,
      payload: n.payload,
      readAt: n.readAt?.toISOString() ?? null,
      createdAt: n.createdAt.toISOString(),
    })),
    devices: user.pushTokens.map((t) => ({
      platform: t.platform,
      token: `${t.token.slice(0, 18)}…`,
      registeredAt: t.createdAt.toISOString(),
    })),
    staffRoles: user.staffRoles.map((s) => ({ venue: s.venue, role: s.role })),
    businesses: user.businesses.map((b) => ({ ...b, createdAt: b.createdAt.toISOString() })),
    reviewReports: user.reviewReports.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
    helpfulVotes: user.reviewHelpfuls.map((h) => ({ ...h, createdAt: h.createdAt.toISOString() })),
  };
}
