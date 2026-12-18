import { analyticsBatchSchema } from '@ordery/shared';
import { RATE_LIMITS, route } from '@/server/api';
import { ingestAnalytics } from '@/server/public/ingest';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Batch of analytics events (≤ 50)',
  description:
    'Write-only. No user id or location is stored. `boost_impression` / `boost_click` with `meta.boostId` ' +
    '(must belong to `venueId`) increment the boost counters; with `meta.bannerId` the banner counters.',
  tags: ['public', 'analytics'],
  auth: 'public',
  body: analyticsBatchSchema,
  rateLimit: RATE_LIMITS.analytics,
  // 50 events with a bounded `meta` each stay far below this.
  maxBodyBytes: 128 * 1024,
  status: 202,
  handler: ({ body, now }) =>
    ingestAnalytics(
      body.events.map((e) => ({
        venueId: e.venueId,
        type: e.type,
        source: e.source,
        tableId: e.tableId ?? null,
        meta: e.meta,
        at: e.at,
      })),
      now,
    ),
});
