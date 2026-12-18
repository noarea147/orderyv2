import { qrContextSchema } from '@ordery/shared';
import { z } from 'zod';
import { RATE_LIMITS, route } from '@/server/api';
import { trackEvent } from '@/server/analytics';
import { requestSource } from '@/server/public/context';
import { resolveQrToken } from '@/server/public/qr';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Resolve a QR token (table QR → venue + table; venue QR → venue)',
  description:
    'Records a `qr_scan` analytics event unless `?track=0` (e.g. when the caller already counted it).',
  tags: ['public'],
  auth: 'public',
  params: z.object({ qrToken: z.string().trim().min(10).max(64) }),
  response: qrContextSchema,
  rateLimit: RATE_LIMITS.search,
  handler: async ({ params, request, url }) => {
    const context = await resolveQrToken(params.qrToken);
    if (url.searchParams.get('track') !== '0') {
      trackEvent({
        venueId: context.venueId,
        type: 'qr_scan',
        // A scan from a browser (no bearer, no explicit source) is a QR web-menu scan.
        source: url.searchParams.get('source')
          ? requestSource(request)
          : requestSource(request) === 'web'
            ? 'qr'
            : 'app',
        tableId: context.table?.id ?? null,
      });
    }
    return context;
  },
});
