import { prisma } from '@ordery/db';
import { idSchema, staffUpdateSchema } from '@ordery/shared';
import { z } from 'zod';
import { audit, route } from '@/server/api';
import { requireAccessTo } from '@/server/biz/common';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ staffId: idSchema });

export const PATCH = route({
  summary: 'Change the role of a team member',
  tags: ['biz:staff'],
  auth: 'user',
  params,
  body: staffUpdateSchema,
  handler: async ({ auth, params, body }) => {
    await requireAccessTo(auth, 'staff', params.staffId, 'staff:manage');
    const before = await prisma.venueStaff.findUniqueOrThrow({ where: { id: params.staffId } });
    const staff = await prisma.venueStaff.update({
      where: { id: params.staffId },
      data: { role: body.role },
    });
    await audit(auth, 'staff.role', 'venue_staff', staff.id, {
      role: { from: before.role, to: body.role },
      userId: staff.userId,
    });
    return { id: staff.id, userId: staff.userId, venueId: staff.venueId, role: staff.role };
  },
});

export const DELETE = route({
  summary: 'Remove a team member from the venue (their account stays)',
  tags: ['biz:staff'],
  auth: 'user',
  params,
  handler: async ({ auth, params }) => {
    await requireAccessTo(auth, 'staff', params.staffId, 'staff:manage');
    const staff = await prisma.venueStaff.delete({ where: { id: params.staffId } });
    await audit(auth, 'staff.remove', 'venue_staff', staff.id, {
      userId: staff.userId,
      role: staff.role,
    });
    return undefined;
  },
});
