/**
 * In-process scheduler for the daily jobs (`runDailyJobs`), started from `src/instrumentation.ts`
 * when `IN_PROCESS_CRON` is on (default with `next dev`). Production on Vercel uses the cron of
 * `apps/web/vercel.json`; a VPS can use either this timer or a crontab line that calls
 * `/api/cron/daily` (see the README). The jobs are idempotent, so overlapping schedulers are harmless.
 */
import { addDaysToLocalDate, localDayBounds, toLocalDate } from '@ordery/shared';

/** Minutes after local midnight (Africa/Tunis) the daily run happens. */
export const DAILY_RUN_OFFSET_MINUTES = 5;

/** The next 00:05 Africa/Tunis strictly after `at`. */
export function nextDailyRun(at: Date): Date {
  const offsetMs = DAILY_RUN_OFFSET_MINUTES * 60_000;
  const today = localDayBounds(toLocalDate(at)).start.getTime() + offsetMs;
  if (today > at.getTime()) return new Date(today);
  return new Date(
    localDayBounds(addDaysToLocalDate(toLocalDate(at), 1)).start.getTime() + offsetMs,
  );
}

const globalForCron = globalThis as typeof globalThis & { __orderyDailyCron?: NodeJS.Timeout };

/**
 * Runs the daily jobs once shortly after start (catches up a missed midnight) and then every day
 * at 00:05 local time. Safe to call more than once per process.
 */
export function startInProcessDailyCron(): void {
  if (globalForCron.__orderyDailyCron) return;
  const run = async (): Promise<void> => {
    const [{ runDailyJobs }, { now }, { log }] = await Promise.all([
      import('./biz/jobs'),
      import('./clock'),
      import('./logger'),
    ]);
    try {
      await runDailyJobs(now());
    } catch (error) {
      log().error({ err: error }, 'in-process daily jobs failed');
    }
  };
  const schedule = (delayMs: number): void => {
    const timer = setTimeout(() => {
      void run().finally(() =>
        schedule(Math.max(1_000, nextDailyRun(new Date()).getTime() - Date.now())),
      );
    }, delayMs);
    timer.unref?.();
    globalForCron.__orderyDailyCron = timer;
  };
  schedule(30_000);
}
