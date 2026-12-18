import { prisma } from '@ordery/db';
import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { ApiError, audit, requireVenueAccess, route } from '@/server/api';
import { roleAt } from '@/server/biz/common';
import { toBizVenueDto } from '@/server/biz/venues';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Unpublish the venue (back to draft: hidden from search, QR menu and public page)',
  tags: ['biz:venue'],
  auth: 'user',
  params: z.object({ venueId: idSchema }),
  handler: async ({ auth, params }) => {
    const ref = await requireVenueAccess(auth, params.venueId, 'venue:publish');
    if (ref.status === 'suspended') {
      throw new ApiError('CONFLICT', 'A suspended venue can only be changed by Ordery', {
        details: { reason: 'suspended' },
      });
    }
    const venue = await prisma.venue.update({ where: { id: ref.id }, data: { status: 'draft' } });
    await audit(auth, 'venue.unpublish', 'venue', venue.id, {
      status: { from: ref.status, to: 'draft' },
    });
    return toBizVenueDto(venue, roleAt(auth, venue.id));
  },
});
