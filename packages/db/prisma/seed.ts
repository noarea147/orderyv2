/**
 * `pnpm db:seed` — truncates every table and loads the demo data set (spec §13).
 * Refuses to run against a production database unless `SEED_ALLOW_PRODUCTION=1`.
 */
import { databaseUrl, redactUrl } from '../scripts/pg-lib';
import { createPrismaClient } from '../src/client';
import { runSeed } from './seed/index';

async function main(): Promise<void> {
  const url = databaseUrl(); // loads the root .env
  if (process.env.NODE_ENV === 'production' && process.env.SEED_ALLOW_PRODUCTION !== '1') {
    throw new Error(
      'Refusing to seed with NODE_ENV=production: the seed TRUNCATES every table. ' +
        'Set SEED_ALLOW_PRODUCTION=1 if you really want demo data there.',
    );
  }
  console.info(`[db:seed] ${redactUrl(url)}`);
  const prisma = createPrismaClient({ url });
  const started = Date.now();
  try {
    const summary = await runSeed(prisma, { log: (m) => console.info(`[db:seed] ${m}`) });
    console.info(`[db:seed] OK in ${((Date.now() - started) / 1000).toFixed(1)} s`);
    for (const [key, value] of Object.entries(summary))
      console.info(`[db:seed]   ${key.padEnd(16)} ${value}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
