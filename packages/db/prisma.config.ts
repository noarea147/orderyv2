import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';
import { defineConfig } from 'prisma/config';

// The single `.env` lives at the repo root. Variables already present in the environment win,
// so CI / tests can point Prisma at another database with DATABASE_URL=...
const here = dirname(fileURLToPath(import.meta.url));
const rootEnv = join(here, '..', '..', '.env');
if (existsSync(rootEnv)) loadEnv({ path: rootEnv });

/** Same default as `.env.example`, so `prisma generate` works on a fresh clone without a `.env`. */
const DEFAULT_DATABASE_URL = 'postgresql://ordery:ordery@localhost:5432/ordery?schema=public';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    url: process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL,
  },
});
