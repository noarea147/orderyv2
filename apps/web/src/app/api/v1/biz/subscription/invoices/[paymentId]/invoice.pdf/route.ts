import { idSchema, localeSchema, toLocale } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { invoicePdf } from '@/server/billing/invoice';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Invoice (A4 PDF) of a paid or refunded payment of the business (?locale=fr|ar|en)',
  tags: ['biz:billing'],
  auth: 'user',
  params: z.object({ paymentId: idSchema }),
  query: z.object({ locale: localeSchema.optional() }),
  handler: async ({ auth, params, query, user }) => {
    const { number, pdf } = await invoicePdf(auth, params.paymentId, query.locale ?? toLocale(user.locale));
    return new Response(new Uint8Array(pdf), {
      headers: {
        'content-type': 'application/pdf',
        'content-disposition': `attachment; filename="${number}.pdf"`,
        'cache-control': 'private, no-store',
      },
    });
  },
});
