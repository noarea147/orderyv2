/**
 * Daily growth jobs (called by `/api/cron/daily` through `runDailyJobs`):
 * end boosts / banners whose window is over, cancel stale unpaid bookings,
 * apply scheduled plan changes and renewals.
 */
import { expireBanners } from '../boosts/banners';
import { expireBoosts } from '../boosts/service';
import { log } from '../logger';
import { runSubscriptionRenewals } from './service';

export interface GrowthJobsResult {
  boosts: { ended: number; cancelledUnpaid: number };
  bannersEnded: number;
  subscriptions: { switched: number; pastDue: number; expired: number };
}

export async function runGrowthJobs(now: Date): Promise<GrowthJobsResult> {
  const boosts = await expireBoosts(now);
  const bannersEnded = await expireBanners(now);
  const subscriptions = await runSubscriptionRenewals(now);
  const result = { boosts, bannersEnded, subscriptions };
  log().info(result, 'growth jobs done');
  return result;
}
