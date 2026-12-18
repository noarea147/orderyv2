import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client';

export const DEFAULT_DATABASE_URL = 'postgresql://ordery:ordery@localhost:5432/ordery?schema=public';

export interface CreatePrismaOptions {
  /** Connection string; defaults to `DATABASE_URL`. */
  url?: string;
  /** Log every SQL query (also enabled by `PRISMA_LOG_QUERIES=1`). */
  logQueries?: boolean;
  /** Max connections of the underlying `pg` pool (default: 10, or `DATABASE_POOL_MAX`). */
  poolMax?: number;
}

function schemaOf(url: string): string | undefined {
  try {
    return new URL(url).searchParams.get('schema') ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * Creates a new client on top of the `pg` driver adapter (Prisma 7 has no Rust query engine).
 * Application code should use the shared {@link prisma} singleton; create your own client only
 * for scripts and tests, and `$disconnect()` it when done.
 */
export function createPrismaClient(options: CreatePrismaOptions = {}): PrismaClient {
  const url = options.url ?? process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL;
  const poolMax = options.poolMax ?? (Number(process.env.DATABASE_POOL_MAX) || 10);
  const adapter = new PrismaPg({ connectionString: url, max: poolMax }, { schema: schemaOf(url) });
  const logQueries = options.logQueries ?? process.env.PRISMA_LOG_QUERIES === '1';
  return new PrismaClient({
    adapter,
    log: logQueries ? ['query', 'warn', 'error'] : ['warn', 'error'],
  });
}

const globalForPrisma = globalThis as typeof globalThis & { __orderyPrisma?: PrismaClient };

/**
 * Process-wide client. Cached on `globalThis` so Next.js hot reloads do not open a new pool on
 * every change. No connection is opened until the first query.
 */
export const prisma: PrismaClient = globalForPrisma.__orderyPrisma ?? createPrismaClient();

if (process.env.NODE_ENV !== 'production') globalForPrisma.__orderyPrisma = prisma;

export { PrismaClient };
