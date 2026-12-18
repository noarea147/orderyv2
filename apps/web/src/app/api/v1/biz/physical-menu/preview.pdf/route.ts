import { physicalMenuCreateSchema } from '@ordery/shared';
import { route } from '@/server/api';
import { previewPdf } from '@/server/physical-menu/preview';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route({
  summary: 'Live PDF preview of a physical menu configuration (nothing is saved)',
  tags: ['biz:physical-menu'],
  auth: 'user',
  body: physicalMenuCreateSchema,
  rateLimit: { name: 'physical-menu-preview', limit: 40, windowSec: 60 },
  handler: async ({ auth, body }) => {
    const pdf = await previewPdf(auth, body);
    return new Response(new Uint8Array(pdf), {
      headers: { 'content-type': 'application/pdf', 'cache-control': 'private, no-store' },
    });
  },
});
