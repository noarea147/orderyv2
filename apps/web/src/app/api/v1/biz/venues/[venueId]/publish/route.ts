import { prisma } from '@ordery/db';
import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { ApiError, audit, requireVenueAccess, route } from '@/server/api';
import { roleAt } from '@/server/biz/common';
import { toBizVenueDto, venueChecklist } from '@/server/biz/venues';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary:
    'Publish the venue (refused with 409 and details.missing while the checklist is incomplete)',
  tags: ['biz:venue'],
  auth: 'user',
  params: z.object({ venueId: idSchema }),
  handler: async ({ auth, params, now }) => {
    const ref = await requireVenueAccess(auth, params.venueId, 'venue:publish');
    if (ref.status === 'suspended' && !auth.isAdmin) {
      throw new ApiError('FORBIDDEN', 'This venue is suspended by Ordery', {
        details: { reason: 'suspended' },
      });
    }
    const checklist = await venueChecklist(ref.id);
    if (!checklist.ready) {
      throw new ApiError('CONFLICT', 'The venue is not ready to be published', {
        details: { reason: 'checklist_incomplete', missing: checklist.missing },
      });
    }
    const current = await prisma.venue.findUniqueOrThrow({
      where: { id: ref.id },
      select: { publishedAt: true },
    });
    const venue = await prisma.venue.update({
      where: { id: ref.id },
      data: { status: 'published', publishedAt: current.publishedAt ?? now },
    });
    await audit(auth, 'venue.publish', 'venue', venue.id, {
      status: { from: ref.status, to: 'published' },
    });
    return toBizVenueDto(venue, roleAt(auth, venue.id));
  },
});
