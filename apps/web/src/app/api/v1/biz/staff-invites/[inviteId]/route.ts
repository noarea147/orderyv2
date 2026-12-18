import { prisma } from '@ordery/db';
import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { audit, route } from '@/server/api';
import { requireAccessTo } from '@/server/biz/common';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const DELETE = route({
  summary: 'Cancel a pending invitation (the link stops working, the seat is freed)',
  tags: ['biz:staff'],
  auth: 'user',
  params: z.object({ inviteId: idSchema }),
  handler: async ({ auth, params, now }) => {
    await requireAccessTo(auth, 'invite', params.inviteId, 'staff:manage');
    await prisma.staffInvite.updateMany({
      where: { id: params.inviteId, acceptedAt: null, revokedAt: null },
      data: { revokedAt: now },
    });
    await audit(auth, 'staff.invite_revoke', 'staff_invite', params.inviteId);
    return undefined;
  },
});
