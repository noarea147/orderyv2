/** Venue staff and invitations (spec §6.11). */
import { isPhoneEmail } from '@/server/auth/phone-email';
import { prisma, type StaffInvite, type StaffRole } from '@ordery/db';
import { randomToken, toLocale, translate } from '@ordery/shared';
import { sendEmail } from '../email';
import { renderEmail } from '../email/template';
import { env } from '../env';
import { log } from '../logger';
import { notify } from '../notifications';

export const INVITE_TTL_DAYS = 7;

export function inviteUrl(token: string): string {
  return `${env.appUrl}/invite/${token}`;
}

export function inviteState(
  invite: StaffInvite,
  at: Date,
): 'pending' | 'accepted' | 'revoked' | 'expired' {
  if (invite.acceptedAt) return 'accepted';
  if (invite.revokedAt) return 'revoked';
  return invite.expiresAt <= at ? 'expired' : 'pending';
}

export function toInviteDto(invite: StaffInvite, at: Date) {
  return {
    id: invite.id,
    email: invite.email,
    phone: invite.phone,
    role: invite.role,
    state: inviteState(invite, at),
    expiresAt: invite.expiresAt,
    createdAt: invite.createdAt,
    /** Link to share (e.g. on WhatsApp) — the same one the email contains. */
    url: inviteUrl(invite.token),
  };
}

/** Members, open invitations and the owner of a venue. */
export async function loadStaff(venueId: string, at: Date) {
  const venue = await prisma.venue.findUniqueOrThrow({
    where: { id: venueId },
    select: {
      business: {
        select: {
          owner: { select: { id: true, name: true, email: true, phoneNumber: true, image: true } },
        },
      },
      staff: {
        orderBy: { createdAt: 'asc' },
        include: {
          user: { select: { id: true, name: true, email: true, phoneNumber: true, image: true } },
        },
      },
      staffInvites: {
        where: { acceptedAt: null, revokedAt: null },
        orderBy: { createdAt: 'desc' },
      },
    },
  });
  const owner = venue.business.owner;
  return {
    owner: {
      userId: owner.id,
      name: owner.name,
      email: owner.email,
      phone: owner.phoneNumber,
      avatar: owner.image,
    },
    members: venue.staff.map((s) => ({
      id: s.id,
      userId: s.userId,
      name: s.user.name,
      email: isPhoneEmail(s.user.email) ? null : s.user.email,
      phone: s.user.phoneNumber,
      avatar: s.user.image,
      role: s.role,
      createdAt: s.createdAt,
    })),
    invites: venue.staffInvites.map((i) => toInviteDto(i, at)),
  };
}

/**
 * Sends the invitation email, and an in-app notification when the person already has an account
 * whose email (or phone) is verified. The link is the secret: it only goes to the invited address
 * itself, never to an account that merely claims that address.
 */
export async function deliverInvite(
  invite: StaffInvite,
  venueName: string,
  inviterName: string,
): Promise<{ emailed: boolean }> {
  const existing = await prisma.user.findFirst({
    where: {
      OR: [
        ...(invite.email
          ? [{ email: { equals: invite.email, mode: 'insensitive' as const } }]
          : []),
        ...(invite.phone ? [{ phoneNumber: invite.phone }] : []),
      ],
    },
    select: { id: true, locale: true, email: true, emailVerified: true, phoneNumber: true, phoneNumberVerified: true },
  });
  const locale = toLocale(existing?.locale);
  const roleLabel = translate(locale, `bizApi.roles.${invite.role}`);
  const url = inviteUrl(invite.token);
  let emailed = false;
  if (invite.email) {
    const content = renderEmail({
      locale,
      title: translate(locale, 'emails.staffInviteSubject', { venue: venueName }),
      body: [
        translate(locale, 'bizApi.staffInvite.body', {
          inviter: inviterName,
          venue: venueName,
          role: roleLabel,
        }),
        translate(locale, 'bizApi.staffInvite.expires', { days: INVITE_TTL_DAYS }),
      ],
      cta: { label: translate(locale, 'bizApi.staffInvite.cta'), url },
    });
    const result = await sendEmail({
      to: invite.email,
      subject: translate(locale, 'emails.staffInviteSubject', { venue: venueName }),
      ...content,
    });
    emailed = result.ok;
  } else {
    // No SMS provider in v1: the dashboard shows the link to share on WhatsApp.
    log().info(
      { inviteId: invite.id, phone: invite.phone },
      'staff invite by phone: share the link',
    );
  }
  const verified =
    !!existing &&
    ((!!invite.email && existing.emailVerified && existing.email.toLowerCase() === invite.email.toLowerCase()) ||
      (!!invite.phone && existing.phoneNumberVerified && existing.phoneNumber === invite.phone));
  if (existing && verified) {
    const params = { venue: venueName };
    await notify(
      existing.id,
      'staff_invite',
      {
        titleKey: 'notifications.staffInvite',
        params,
        title: translate(locale, 'notifications.staffInvite', params),
        url: `/invite/${invite.token}`,
      },
      { push: true },
    );
  }
  return { emailed };
}

export async function createInvite(
  venueId: string,
  input: { email?: string; phone?: string; role: StaffRole },
  invitedById: string,
  at: Date,
) {
  // A new invitation to the same person replaces the pending one.
  await prisma.staffInvite.updateMany({
    where: {
      venueId,
      acceptedAt: null,
      revokedAt: null,
      OR: [
        ...(input.email ? [{ email: { equals: input.email, mode: 'insensitive' as const } }] : []),
        ...(input.phone ? [{ phone: input.phone }] : []),
      ],
    },
    data: { revokedAt: at },
  });
  return prisma.staffInvite.create({
    data: {
      venueId,
      email: input.email?.toLowerCase() ?? null,
      phone: input.phone ?? null,
      role: input.role,
      token: randomToken(24),
      invitedById,
      expiresAt: new Date(at.getTime() + INVITE_TTL_DAYS * 86_400_000),
      createdAt: at,
    },
  });
}
