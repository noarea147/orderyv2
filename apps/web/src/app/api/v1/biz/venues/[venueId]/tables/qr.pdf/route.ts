import { idSchema, localeSchema, queryBoolean } from '@ordery/shared';
import { z } from 'zod';
import { requireVenueAccess, route } from '@/server/api';
import { renderQrSheet, safeFilename } from '@/server/biz/tables';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary:
    'Print-ready A4 PDF of table QR codes (venue branding, labels, zones); ?tableIds=a,b to pick, ?venueQr=1 adds the general venue QR first',
  tags: ['biz:tables'],
  auth: 'user',
  params: z.object({ venueId: idSchema }),
  query: z.object({
    tableIds: z.string().max(10_000).optional(),
    venueQr: queryBoolean,
    locale: localeSchema.optional(),
  }),
  handler: async ({ auth, params, query, user }) => {
    const venue = await requireVenueAccess(auth, params.venueId, 'table:read');
    const pdf = await renderQrSheet(venue.id, {
      tableIds: query.tableIds?.split(',').filter(Boolean),
      includeVenueQr: query.venueQr ?? true,
      locale: query.locale ?? user.locale,
    });
    return new Response(new Uint8Array(pdf), {
      headers: {
        'content-type': 'application/pdf',
        'content-disposition': `attachment; filename="${safeFilename(venue.slug)}-qr-tables.pdf"`,
        'cache-control': 'private, no-store',
      },
    });
  },
});
