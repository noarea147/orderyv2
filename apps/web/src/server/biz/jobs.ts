/**
 * Daily maintenance jobs, run by `GET|POST /api/cron/daily` (any scheduler: Vercel Cron, a VPS
 * crontab with curl, GitHub Actions). Every job is idempotent: running it twice is harmless.
 */
import { prisma } from '@tawla/db';
import { localDayBounds, toLocalDate } from '@tawla/shared';
import { runGrowthJobs, type GrowthJobsResult } from '../billing/jobs';
import { log } from '../logger';
import { archivePastEvents } from './events';

/**
 * "Reset all at midnight": items marked sold out BEFORE today's local midnight (Africa/Tunis) come
 * back, for venues that enabled `resetAvailabilityAtMidnight`. Items sold out today stay sold out,
 * so a late or repeated run never undoes today's work.
 */
export async function runDailyAvailabilityReset(
  at: Date,
  options: { venueIds?: string[] } = {},
): Promise<{ venues: number; items: number }> {
  const midnight = localDayBounds(toLocalDate(at)).start;
  const venues = await prisma.venue.findMany({
    where: {
      resetAvailabilityAtMidnight: true,
      ...(options.venueIds ? { id: { in: options.venueIds } } : {}),
    },
    select: { id: true },
  });
  if (venues.length === 0) return { venues: 0, items: 0 };
  const result = await prisma.menuItem.updateMany({
    where: {
      available: false,
      updatedAt: { lt: midnight },
      section: { menu: { venueId: { in: venues.map((v) => v.id) } } },
    },
    data: { available: true },
  });
  return { venues: venues.length, items: result.count };
}

export interface DailyJobsResult {
  at: string;
  availability: { venues: number; items: number };
  eventsArchived: number;
  /** Boost / banner expiry and subscription renewals (growth area). */
  growth: GrowthJobsResult;
}

export async function runDailyJobs(at: Date): Promise<DailyJobsResult> {
  const availability = await runDailyAvailabilityReset(at);
  const eventsArchived = await archivePastEvents(at);
  const growth = await runGrowthJobs(at);
  const result = { at: at.toISOString(), availability, eventsArchived, growth };
  log().info(result, 'daily jobs done');
  return result;
}
