import { autoTranslateSchema } from '@ordery/shared';
import { ApiError, RATE_LIMITS, route } from '@/server/api';
import { aiEnabled, translateTexts } from '@/server/biz/ai';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export const POST = route({
  summary:
    'Translate menu texts (names, descriptions) into the other languages with AI. 404 when AI is not configured',
  tags: ['biz:ai'],
  auth: 'user',
  body: autoTranslateSchema,
  rateLimit: RATE_LIMITS.ai,
  handler: async ({ auth, body }) => {
    // Any owner or staff member allowed to translate at one of their venues.
    const allowed =
      auth.isAdmin ||
      auth.memberships.venues.some((v) => ['owner', 'manager', 'editor'].includes(v.role));
    if (!allowed)
      throw new ApiError('FORBIDDEN', undefined, { details: { action: 'menu:translate' } });
    if (!aiEnabled())
      throw new ApiError('NOT_FOUND', 'AI translation is not available', {
        details: { reason: 'ai_disabled' },
      });
    return { items: await translateTexts(body.texts, body.from, body.to) };
  },
});
