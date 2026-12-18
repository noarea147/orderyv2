import { IMAGE_MAX_BYTES, idSchema } from '@ordery/shared';
import { z } from 'zod';
import { ApiError, RATE_LIMITS, requireVenueAccess, route } from '@/server/api';
import { aiEnabled, importMenuFromPhoto } from '@/server/biz/ai';
import { sniffImage } from '@/server/images';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export const POST = route({
  summary:
    'Read a menu photo with AI (multipart `file`): returns sections, items and prices to review, then POST import/commit. 404 when AI is not configured',
  tags: ['biz:import'],
  auth: 'user',
  params: z.object({ venueId: idSchema }),
  rateLimit: RATE_LIMITS.ai,
  handler: async ({ auth, params, request }) => {
    await requireVenueAccess(auth, params.venueId, 'menu:import');
    if (!aiEnabled())
      throw new ApiError('NOT_FOUND', 'AI import is not available', {
        details: { reason: 'ai_disabled' },
      });
    const form = await request.formData().catch(() => null);
    const file = form?.get('file');
    if (!(file instanceof Blob))
      throw new ApiError('VALIDATION_ERROR', undefined, {
        details: { fieldErrors: { file: ['required'] } },
      });
    if (file.size > IMAGE_MAX_BYTES)
      throw new ApiError('VALIDATION_ERROR', 'The photo is too large (max 8 MB)', { status: 413 });
    const bytes = Buffer.from(await file.arrayBuffer());
    const kind = sniffImage(bytes);
    if (!kind)
      throw new ApiError('VALIDATION_ERROR', 'Send a JPG, PNG, WebP or HEIC photo', {
        status: 415,
      });
    const media =
      kind === 'jpeg'
        ? 'image/jpeg'
        : kind === 'png'
          ? 'image/png'
          : kind === 'webp'
            ? 'image/webp'
            : 'image/heic';
    const menu = await importMenuFromPhoto(bytes, media);
    return {
      menu,
      stats: {
        sections: menu.sections.length,
        items: menu.sections.reduce((n, s) => n + s.items.length, 0),
        variants: menu.sections.reduce(
          (n, s) => n + s.items.reduce((k, i) => k + i.variants.length, 0),
          0,
        ),
      },
    };
  },
});
