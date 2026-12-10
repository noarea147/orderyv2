import { timingSafeEqual } from 'node:crypto';
import { ApiError, env, route } from '@/server/api';
import { runDailyJobs } from '@/server/biz/jobs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** `Authorization: Bearer <CRON_SECRET>` (Vercel Cron's format) or `x-cron-secret: <CRON_SECRET>`. */
function assertCron(request: Request): void {
  const expected = env.cronSecret;
  if (!expected) {
    if (env.devToolsEnabled) return; // dev convenience; production always needs the secret
    throw new ApiError('UNAUTHORIZED', 'CRON_SECRET is not configured');
  }
  const header = request.headers.get('authorization') ?? '';
  const given = header.startsWith('Bearer ')
    ? header.slice(7)
    : (request.headers.get('x-cron-secret') ?? '');
  if (!given || !sameSecret(given, expected)) throw new ApiError('UNAUTHORIZED');
}

const config = {
  summary: 'Daily jobs: midnight availability reset and archiving of past events (CRON_SECRET)',
  tags: ['cron'],
  auth: 'public' as const,
  csrf: false,
  hidden: true,
  handler: async ({ request, now }: { request: Request; now: Date }) => {
    assertCron(request);
    return runDailyJobs(now);
  },
};

export const GET = route(config);
export const POST = route(config);
