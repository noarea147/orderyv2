/**
 * Deleting a business (owner only, `DELETE /biz/businesses/:id`): its venues and everything under
 * them go (menus, tables, events, reviews, orders, boosts, staff roles and invitations), the stored
 * images its people uploaded are removed, and payment records stay for the platform's books with
 * no link to the business. Afterwards the owner's account can be deleted like any other.
 *
 * Refused while something the owner paid for is still running: a physical menu order that is paid
 * but not delivered yet, or a paid boost / banner that is still active.
 */
import { prisma, readImageList } from '@ordery/db';
import { audit, type AuditActor } from '../audit';
import { ApiError } from '../errors';
import { revalidateVenueMenu } from '../orders/cache';
import { deleteOwnedImageFiles } from '../uploads';

/** Physical orders that are paid for and not in the owner's hands yet. */
const UNSETTLED_PHYSICAL = ['paid', 'in_production', 'shipped'] as const;

export interface BusinessDeletionBlockers {
  physicalOrders: number;
  boosts: number;
  banners: number;
}

/** What still stands in the way of deleting the business (all zero = it can be deleted). */
export async function businessDeletionBlockers(businessId: string, now: Date): Promise<BusinessDeletionBlockers> {
  const [physicalOrders, boosts, banners] = await Promise.all([
    prisma.physicalMenuOrder.count({
      where: { venue: { businessId }, status: { in: [...UNSETTLED_PHYSICAL] } },
    }),
    prisma.boost.count({
      where: { venue: { businessId }, status: 'active', endsAt: { gt: now }, priceMillimes: { gt: 0 } },
    }),
    prisma.banner.count({
      where: { businessId, status: 'active', endsAt: { gt: now }, priceMillimes: { gt: 0 } },
    }),
  ]);
  return { physicalOrders, boosts, banners };
}

function sameName(a: string, b: string): boolean {
  const fold = (value: string) => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('fr');
  return fold(a) === fold(b);
}

/**
 * Deletes the business after the two checks: `confirmName` is its display name, and nothing paid
 * is still running. The caller has already been authorized (`business:delete`).
 */
export async function deleteBusiness(
  businessId: string,
  options: { confirmName: string; actor: AuditActor; now: Date },
): Promise<{ deleted: true; venues: number }> {
  const business = await prisma.business.findUnique({
    where: { id: businessId },
    select: {
      id: true,
      ownerId: true,
      displayName: true,
      banners: { select: { image: true } },
      venues: {
        select: {
          id: true,
          coverImage: true,
          logo: true,
          photos: { select: { url: true } },
          events: { select: { coverImage: true } },
          staff: { select: { userId: true } },
          menus: { select: { sections: { select: { items: { select: { photo: true } } } } } },
          reviews: { select: { userId: true, photos: true } },
        },
      },
    },
  });
  if (!business) throw new ApiError('NOT_FOUND', 'Business not found');
  if (!sameName(options.confirmName, business.displayName)) {
    throw new ApiError('BAD_REQUEST', 'Type the name of the business to confirm the deletion', {
      details: { reason: 'confirmation_required', expected: 'displayName' },
    });
  }
  const blockers = await businessDeletionBlockers(business.id, options.now);
  if (blockers.physicalOrders + blockers.boosts + blockers.banners > 0) {
    throw new ApiError('CONFLICT', 'This business still has paid purchases in progress', {
      details: { reason: 'business_has_open_purchases', messageKey: 'bizApi.businessDelete.blocked', ...blockers },
    });
  }

  // Images to remove once the rows are gone: the team's uploads, and the photos of the reviews.
  const team = new Set([business.ownerId]);
  const teamImages: unknown[] = business.banners.map((b) => b.image);
  const reviewImages = new Map<string, unknown[]>();
  for (const venue of business.venues) {
    for (const member of venue.staff) team.add(member.userId);
    teamImages.push(venue.coverImage, venue.logo);
    teamImages.push(...venue.photos.map((p) => p.url), ...venue.events.map((e) => e.coverImage));
    for (const menu of venue.menus)
      for (const section of menu.sections) teamImages.push(...section.items.map((i) => i.photo));
    for (const review of venue.reviews) {
      const photos = readImageList(review.photos);
      if (!review.userId || photos.length === 0) continue;
      reviewImages.set(review.userId, [...(reviewImages.get(review.userId) ?? []), ...photos]);
    }
  }

  await prisma.$transaction(async (tx) => {
    // Venues cascade to everything under them; payments keep their amounts, without the business.
    await tx.business.delete({ where: { id: business.id } });
    await audit(options.actor, 'business.delete', 'business', business.id, { venues: business.venues.length }, tx);
  });

  await deleteOwnedImageFiles(teamImages, [...team]);
  for (const [userId, photos] of reviewImages) await deleteOwnedImageFiles(photos, [userId]);
  for (const venue of business.venues) revalidateVenueMenu(venue.id);
  return { deleted: true, venues: business.venues.length };
}
