import { route } from '@/server/api';
import { aiEnabled } from '@/server/biz/ai';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Whether the optional AI features (photo import, auto-translate) are available',
  tags: ['biz:ai'],
  auth: 'user',
  handler: () => {
    const enabled = aiEnabled();
    return { enabled, photoImport: enabled, translate: enabled };
  },
});
