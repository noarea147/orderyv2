import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { prisma } from '@ordery/db';
import {
  createTranslator,
  emailSchema,
  phoneSchema,
  venueCreateSchema,
  type Locale,
} from '@ordery/shared';
import { z } from 'zod';
import { ApiError, audit } from '@/server/api';
import type { AuthUser } from '@/server/auth/context';
import { isPhoneEmail } from '@/server/auth/phone-email';
import { createDraftVenue } from '@/server/biz/create-draft';
import { sendEmail } from '@/server/email';
import { renderEmail } from '@/server/email/template';
import { env } from '@/server/env';

const ownerEmail = emailSchema.refine(
  (email) => !isPhoneEmail(email) && !email.endsWith('.invalid'),
);
export const onboardingSchema = z.object({
  email: ownerEmail,
  venue: venueCreateSchema.omit({ businessId: true }).extend({ phone: phoneSchema }),
});
export const inviteSchema = z.object({
  email: ownerEmail,
  delivery: z.enum(['email', 'copy']),
  locale: z.enum(['fr', 'ar', 'en']),
});
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export async function onboardBusiness(
  body: z.infer<typeof onboardingSchema>,
  user: AuthUser,
  now: Date,
) {
  return prisma.$transaction(async (tx) => {
    const free = await tx.plan.findUniqueOrThrow({ where: { code: 'free' } });
    const { name, phone } = body.venue;
    // Business requires an owner. Keep pending venues isolated from real accounts until acceptance.
    const holder = await tx.user.create({
      data: {
        email: randomUUID() + '@pending.ordery.invalid',
        name,
        banned: true,
        banReason: 'pending-owner',
      },
    });
    const business = await tx.business.create({
      data: {
        displayName: name,
        legalName: name,
        ownerId: holder.id,
        pendingOwnerEmail: body.email,
        email: body.email,
        phone,
        planId: free.id,
        subscription: {
          create: {
            planId: free.id,
            currentPeriodStart: now,
            currentPeriodEnd: new Date(now.getTime() + 3650 * 86400000),
          },
        },
      },
    });
    const venue = await createDraftVenue(tx, business.id, body.venue, user, now);
    await audit(user, 'admin.business.create', 'business', business.id, { venueId: venue.id }, tx);
    return { businessId: business.id, venueId: venue.id };
  });
}

export async function issueOwnerInvite(
  businessId: string,
  body: z.infer<typeof inviteSchema>,
  user: AuthUser,
  now: Date,
) {
  const token = randomBytes(32).toString('hex');
  const expiresAt = new Date(now.getTime() + 48 * 3600000);
  const business = await prisma.$transaction(async (tx) => {
    const result = await tx.business.updateMany({
      where: { id: businessId, pendingOwnerEmail: { not: null } },
      data: {
        pendingOwnerEmail: body.email,
        email: body.email,
        ownerInviteHash: hash(token),
        ownerInviteExpiresAt: expiresAt,
      },
    });
    if (!result.count) throw new ApiError('CONFLICT', 'This business has no pending handover.');
    await audit(
      user,
      'admin.business.invite',
      'business',
      businessId,
      { delivery: body.delivery, expiresAt },
      tx,
    );
    return tx.business.findUniqueOrThrow({
      where: { id: businessId },
      select: { displayName: true },
    });
  });
  // Keep the secret out of request paths, server logs and sign-in redirects.
  const link = new URL('/claim-business/' + businessId, env.appUrl);
  link.hash = token;
  if (body.delivery === 'copy') return { url: link.href, expiresAt };
  const locale: Locale = body.locale;
  const t = createTranslator(locale);
  const subject = t('merchantSetup.subject', { name: business.displayName });
  const result = await sendEmail({
    to: body.email,
    subject,
    ...renderEmail({
      locale,
      title: subject,
      body: [t('merchantSetup.intro'), t('merchantSetup.expiry')],
      cta: { label: t('merchantSetup.accept'), url: link.href },
    }),
  });
  return { sent: result.ok, expiresAt };
}

export async function acceptOwnerInvite(
  businessId: string,
  token: string,
  user: AuthUser,
  now: Date,
) {
  return prisma.$transaction(async (tx) => {
    const where = {
      id: businessId,
      ownerInviteHash: hash(token),
      ownerInviteExpiresAt: { gt: now },
      pendingOwnerEmail: user.email.toLowerCase(),
    };
    const pending = await tx.business.findFirst({
      where,
      select: { ownerId: true, venues: { select: { id: true }, take: 1 } },
    });
    const venue = pending?.venues[0];
    if (!pending || !venue) throw new ApiError('FORBIDDEN', 'Invalid invitation or account.');
    const claim = await tx.business.updateMany({
      where: { ...where, ownerId: pending.ownerId },
      data: {
        ownerId: user.id,
        pendingOwnerEmail: null,
        ownerInviteHash: null,
        ownerInviteExpiresAt: null,
      },
    });
    if (!claim.count) throw new ApiError('CONFLICT', 'Invitation already used.');
    await tx.user.deleteMany({
      where: {
        id: pending.ownerId,
        banned: true,
        banReason: 'pending-owner',
        email: { endsWith: '@pending.ordery.invalid' },
        accounts: { none: {} },
        businesses: { none: {} },
      },
    });
    await audit(user, 'business.claim', 'business', businessId, { venueId: venue.id }, tx);
    return { venue };
  });
}
