import { prisma } from '@ordery/db';
import { idSchema, staffInviteSchema } from '@ordery/shared';
import { z } from 'zod';
import {
  ApiError,
  assertPlanFeature,
  assertPlanLimit,
  audit,
  getVenuePlan,
  requireVenueAccess,
  route,
} from '@/server/api';
import { createInvite, deliverInvite, loadStaff, toInviteDto } from '@/server/biz/staff';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ venueId: idSchema });

export const GET = route({
  summary: 'Team of the venue: owner, members with roles, pending invitations, plan seats',
  tags: ['biz:staff'],
  auth: 'user',
  params,
  handler: async ({ auth, params, now }) => {
    await requireVenueAccess(auth, params.venueId, 'staff:read');
    const [team, plan] = await Promise.all([
      loadStaff(params.venueId, now),
      getVenuePlan(params.venueId),
    ]);
    const pending = team.invites.filter((i) => i.state === 'pending').length;
    return { ...team, seats: { used: team.members.length + pending, limit: plan.limits.staff } };
  },
});

export const POST = route({
  summary:
    'Invite a team member by email or phone with a role (manager, waiter, editor). Returns the invitation link to share',
  tags: ['biz:staff'],
  auth: 'user',
  params,
  body: staffInviteSchema,
  status: 201,
  rateLimit: { limit: 30, windowSec: 3600 },
  handler: async ({ auth, params, body, user, now }) => {
    const venue = await requireVenueAccess(auth, params.venueId, 'staff:manage');
    await assertPlanFeature(venue.businessId, 'staff');
    const member = await prisma.venueStaff.findFirst({
      where: {
        venueId: venue.id,
        user: {
          OR: [
            ...(body.email
              ? [{ email: { equals: body.email, mode: 'insensitive' as const } }]
              : []),
            ...(body.phone ? [{ phoneNumber: body.phone }] : []),
          ],
        },
      },
    });
    if (member)
      throw new ApiError('CONFLICT', 'This person is already on the team', {
        details: { staffId: member.id },
      });
    const owner = await prisma.business.findUniqueOrThrow({
      where: { id: venue.businessId },
      select: { owner: { select: { email: true, phoneNumber: true } } },
    });
    if (
      (body.email && owner.owner.email.toLowerCase() === body.email.toLowerCase()) ||
      (body.phone && owner.owner.phoneNumber === body.phone)
    ) {
      throw new ApiError('CONFLICT', 'The owner already has every permission');
    }
    // Re-inviting the same person does not take a second seat.
    const replacing = await prisma.staffInvite.count({
      where: {
        venueId: venue.id,
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { gt: now },
        OR: [
          ...(body.email ? [{ email: { equals: body.email, mode: 'insensitive' as const } }] : []),
          ...(body.phone ? [{ phone: body.phone }] : []),
        ],
      },
    });
    if (replacing === 0) await assertPlanLimit(venue.businessId, 'staff', { venueId: venue.id });
    const invite = await createInvite(venue.id, body, user.id, now);
    const delivery = await deliverInvite(invite, venue.name, user.name);
    await audit(auth, 'staff.invite', 'staff_invite', invite.id, {
      email: body.email ?? null,
      phone: body.phone ?? null,
      role: body.role,
    });
    return { ...toInviteDto(invite, now), emailed: delivery.emailed };
  },
});
