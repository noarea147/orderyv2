/**
 * Node.js start-up work (see `instrumentation.ts`):
 * - refuses to boot a production deploy whose configuration fails open (dev secrets, mock payments);
 * - starts the in-process daily jobs timer when `IN_PROCESS_CRON` is on (default with `next dev`).
 */
import { startInProcessDailyCron } from './server/cron';
import { assertProductionConfig, env } from './server/env';

export async function registerNode(): Promise<void> {
  if (process.env.NEXT_PHASE === 'phase-production-build') return;
  assertProductionConfig();
  if (env.inProcessCron) startInProcessDailyCron();
}
