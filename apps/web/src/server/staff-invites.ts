/** Staff invitation lookup + acceptance (the invite link is `/invite/<token>`). */
import { prisma, type StaffRole } from '@ordery/db';
import type { AuthUser } from './auth/context';
import { audit } from './audit';
import { now as clockNow } from './clock';
import { ApiError } from './errors';

export type InviteState = 'pending' | 'accepted' | 'revoked' | 'expired';

export interface InviteInfo {
  token: string;
  state: InviteState;
  role: StaffRole;
  venue: { id: string; name: string; slug: string };
  /** Masked recipient (`n•••@ordery.local`, `+216 •• ••• 456`), to show who it was meant for. */
  recipient: string | null;
  expiresAt: string;
}

function mask(email: string | null, phone: string | null): string | null {
  if (email) {
    const [local = '', domain = ''] = email.split('@');
    return `${local.slice(0, 1)}•••@${domain}`;
  }
  if (phone) return `+216 •• ••• ${phone.slice(-3)}`;
  return null;
}

/** Public details of an invitation, or null when the token is unknown. */
export async function getInvite(token: string, at: Date = clockNow()): Promise<InviteInfo | null> {
  const invite = await prisma.staffInvite.findUnique({
    where: { token },
    include: { venue: { select: { id: true, name: true, slug: true } } },
  });
  if (!invite) return null;
  const state: InviteState = invite.acceptedAt
    ? 'accepted'
    : invite.revokedAt
      ? 'revoked'
      : invite.expiresAt <= at
        ? 'expired'
        : 'pending';
  return {
    token: invite.token,
    state,
    role: invite.role,
    venue: invite.venue,
    recipient: mask(invite.email, invite.phone),
    expiresAt: invite.expiresAt.toISOString(),
  };
}

/**
 * Accepts an invitation for the signed-in user: creates (or updates) their `VenueStaff` role and
 * marks the invitation used. Two things are needed: the token of the link (sent to the invited
 * address, or handed over by the owner for phone invitations) and an account on that email or
 * phone. Nothing is ever attached to an account from its email or phone alone.
 */
export async function acceptInvite(token: string, user: AuthUser, at: Date = clockNow()) {
  const invite = await prisma.staffInvite.findUnique({
    where: { token },
    include: { venue: { select: { id: true, name: true, slug: true, business: { select: { ownerId: true } } } } },
  });
  if (!invite) throw new ApiError('NOT_FOUND', 'Invitation not found');
  if (invite.acceptedAt) throw new ApiError('CONFLICT', 'This invitation was already used', { details: { state: 'accepted' } });
  if (invite.revokedAt) throw new ApiError('CONFLICT', 'This invitation was cancelled', { details: { state: 'revoked' } });
  if (invite.expiresAt <= at) throw new ApiError('CONFLICT', 'This invitation has expired', { details: { state: 'expired' } });

  const emailMatches = invite.email ? invite.email.toLowerCase() === user.email.toLowerCase() : false;
  const phoneMatches = invite.phone ? invite.phone === user.phone : false;
  if (!emailMatches && !phoneMatches) {
    throw new ApiError('FORBIDDEN', 'This invitation was sent to another account', {
      details: { reason: 'recipient_mismatch' },
    });
  }
  if (invite.venue.business.ownerId === user.id) {
    throw new ApiError('CONFLICT', 'You already own this venue');
  }

  const membership = await prisma.$transaction(async (tx) => {
    const staff = await tx.venueStaff.upsert({
      where: { venueId_userId: { venueId: invite.venueId, userId: user.id } },
      create: { venueId: invite.venueId, userId: user.id, role: invite.role },
      update: { role: invite.role },
    });
    await tx.staffInvite.update({ where: { id: invite.id }, data: { acceptedAt: at } });
    await audit(user, 'staff_invite.accept', 'venue_staff', staff.id, { venueId: invite.venueId, role: invite.role }, tx);
    return staff;
  });

  return {
    venue: { id: invite.venue.id, name: invite.venue.name, slug: invite.venue.slug },
    role: membership.role,
  };
}
