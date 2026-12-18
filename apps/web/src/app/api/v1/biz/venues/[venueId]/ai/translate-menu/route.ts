import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { ApiError, RATE_LIMITS, audit, requireVenueAccess, route } from '@/server/api';
import { aiEnabled } from '@/server/biz/ai';
import { fillMissingTranslations } from '@/server/biz/translate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export const POST = route({
  summary:
    'Fill every missing Arabic / English (or French) name and description of the venue menu with AI, from the French text',
  tags: ['biz:ai'],
  auth: 'user',
  params: z.object({ venueId: idSchema }),
  body: z.object({ menuId: idSchema.optional(), overwrite: z.boolean().default(false) }),
  rateLimit: RATE_LIMITS.ai,
  handler: async ({ auth, params, body, now }) => {
    const venue = await requireVenueAccess(auth, params.venueId, 'menu:translate');
    if (!aiEnabled())
      throw new ApiError('NOT_FOUND', 'AI translation is not available', {
        details: { reason: 'ai_disabled' },
      });
    const result = await fillMissingTranslations(
      venue.id,
      { menuId: body.menuId, overwrite: body.overwrite },
      now,
    );
    await audit(auth, 'menu.auto_translate', 'venue', venue.id, result);
    return result;
  },
});
