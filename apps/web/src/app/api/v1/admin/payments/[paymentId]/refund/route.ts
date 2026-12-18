import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { authorize, route } from '@/server/api';
import { refundPayment } from '@/server/admin/refunds';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Record a paid payment as refunded (the money is returned through the provider back-office when it has no refund API)',
  tags: ['admin'],
  auth: 'admin',
  params: z.object({ paymentId: idSchema }),
  body: z.object({ reason: z.string().trim().max(300).nullish() }),
  handler: async ({ auth, params, body, now }) => {
    authorize(auth, 'boost:admin');
    return refundPayment(params.paymentId, { actor: auth, reason: body.reason ?? null, now });
  },
});
