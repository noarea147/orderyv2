/**
 * `pnpm db:bootstrap [--admin you@example.com]` — first data of a real platform (never demo data).
 *
 * Fills the empty reference tables (plans, pricing, catalog, neighborhoods, print templates), adds
 * the Ramadan dates of this year and the next one, and gives the admin role to an existing account.
 * Safe to run on every release: it changes no existing row except the role asked for.
 */
import { databaseUrl, redactUrl } from '../scripts/pg-lib';
import { createPrismaClient } from '../src/client';
import { seedReferenceData } from './seed/reference';

function adminEmail(args: string[]): string | null {
  const i = args.indexOf('--admin');
  if (i === -1) return null;
  const email = args[i + 1]?.trim().toLowerCase();
  if (!email?.includes('@')) throw new Error('usage: db:bootstrap [--admin <email>]');
  return email;
}

async function main(): Promise<void> {
  const admin = adminEmail(process.argv.slice(2));
  const url = databaseUrl(); // loads the root .env
  console.info(`[db:bootstrap] ${redactUrl(url)}`);
  const prisma = createPrismaClient({ url });
  try {
    const { filled } = await seedReferenceData(prisma, { now: new Date() });
    console.info(
      `[db:bootstrap] ${filled.length ? `filled: ${filled.join(', ')}` : 'reference data already there'}`,
    );
    if (admin) {
      const { count } = await prisma.user.updateMany({
        where: { email: admin },
        data: { role: 'admin' },
      });
      if (count === 0)
        throw new Error(`no account with the email ${admin}: sign up on the site first`);
      console.info(`[db:bootstrap] ${admin} is now an admin`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? `[db:bootstrap] ${err.message}` : err);
  process.exit(1);
});
