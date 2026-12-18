import { qrUrl, idSchema, queryBoolean } from '@ordery/shared';
import { z } from 'zod';
import { env, requireVenueAccess, route } from '@/server/api';
import { prisma } from '@ordery/db';
import { qrSvgResponse, safeFilename } from '@/server/biz/tables';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'General venue QR code (no table) as SVG; ?download=1 for an attachment',
  tags: ['biz:tables'],
  auth: 'user',
  params: z.object({ venueId: idSchema }),
  query: z.object({ download: queryBoolean }),
  handler: async ({ auth, params, query }) => {
    await requireVenueAccess(auth, params.venueId, 'venue:read_private');
    const venue = await prisma.venue.findUniqueOrThrow({
      where: { id: params.venueId },
      select: { slug: true, qrToken: true },
    });
    return qrSvgResponse(
      qrUrl(env.appUrl, venue.qrToken),
      `${safeFilename(venue.slug)}-qr.svg`,
      query.download ?? false,
    );
  },
});
