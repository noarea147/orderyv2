import { idSchema, localeSchema, queryBoolean, toLocale } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { safeName } from '@/server/physical-menu/admin';
import { swapGuidePdf } from '@/server/physical-menu/swap';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Printable one-page Swap Guide for the staff (?locale=fr|ar|en)',
  tags: ['biz:physical-menu'],
  auth: 'user',
  params: z.object({ orderId: idSchema }),
  query: z.object({ locale: localeSchema.optional(), inline: queryBoolean }),
  handler: async ({ auth, params, query, user }) => {
    const pdf = await swapGuidePdf(auth, params.orderId, query.locale ?? toLocale(user.locale));
    return new Response(new Uint8Array(pdf), {
      headers: {
        'content-type': 'application/pdf',
        'content-disposition': `${query.inline ? 'inline' : 'attachment'}; filename="swap-guide-${safeName(params.orderId.slice(-6))}.pdf"`,
        'cache-control': 'private, no-store',
      },
    });
  },
});
