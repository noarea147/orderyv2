import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { route } from '@/server/api';
import { loadTemplate, templatePreviewSvg } from '@/server/physical-menu/templates';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Vector preview (SVG) of a template layout, optionally in a theme colour (?color=%23RRGGBB)',
  tags: ['biz:physical-menu'],
  auth: 'public',
  params: z.object({ templateId: idSchema }),
  query: z.object({ color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional() }),
  handler: async ({ params, query }) => {
    const template = await loadTemplate(params.templateId);
    return new Response(templatePreviewSvg(template, query.color), {
      headers: {
        'content-type': 'image/svg+xml; charset=utf-8',
        'cache-control': 'public, max-age=300',
      },
    });
  },
});
