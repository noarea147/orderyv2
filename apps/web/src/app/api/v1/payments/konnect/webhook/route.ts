import { konnectWebhookSchema, okSchema } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { handleKonnectWebhook } from '@/server/payments';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const querySchema = konnectWebhookSchema.extend({
  /** Mock flow only (`PAYMENT_MOCK=true`): outcome chosen on `/dev/konnect/<ref>`. */
  status: z.enum(['paid', 'failed']).optional(),
  /** Mock flow only: HMAC-SHA256 of `<payment_ref>:<status>` with `KONNECT_WEBHOOK_SECRET`. */
  sig: z.string().max(128).optional(),
});

const config = {
  summary: 'Konnect webhook (payment_ref is verified with the Konnect API; mock calls are HMAC-signed)',
  tags: ['payments'],
  auth: 'public',
  // Called server-to-server by Konnect: no browser origin to check.
  csrf: false,
  query: querySchema,
  response: okSchema.extend({ status: z.string() }),
} as const;

const handler = async ({ query, request }: { query: z.infer<typeof querySchema>; request: Request }) => {
  const payment = await handleKonnectWebhook({
    paymentRef: query.payment_ref,
    mockStatus: query.status,
    signature: query.sig ?? request.headers.get('x-ordery-signature'),
  });
  return { ok: true as const, status: payment.status };
};

// Konnect calls the webhook with GET; POST is accepted for the mock page and other gateways.
export const GET = route({ ...config, handler });
export const POST = route({ ...config, handler });
