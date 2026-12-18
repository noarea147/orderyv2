import { prisma } from '@ordery/db';
import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { ApiError, audit, route } from '@/server/api';
import { requireAccessTo } from '@/server/biz/common';
import { INVITE_TTL_DAYS, deliverInvite, toInviteDto } from '@/server/biz/staff';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Send a pending (or expired) invitation again and extend it by 7 days',
  tags: ['biz:staff'],
  auth: 'user',
  params: z.object({ inviteId: idSchema }),
  rateLimit: { limit: 10, windowSec: 3600 },
  handler: async ({ auth, params, user, now }) => {
    const venue = await requireAccessTo(auth, 'invite', params.inviteId, 'staff:manage');
    const current = await prisma.staffInvite.findUniqueOrThrow({ where: { id: params.inviteId } });
    if (current.acceptedAt || current.revokedAt) {
      throw new ApiError('CONFLICT', 'This invitation is no longer open', {
        details: { state: current.acceptedAt ? 'accepted' : 'revoked' },
      });
    }
    const invite = await prisma.staffInvite.update({
      where: { id: current.id },
      data: { expiresAt: new Date(now.getTime() + INVITE_TTL_DAYS * 86_400_000) },
    });
    const delivery = await deliverInvite(invite, venue.name, user.name);
    await audit(auth, 'staff.invite_resend', 'staff_invite', invite.id);
    return { ...toInviteDto(invite, now), emailed: delivery.emailed };
  },
});
