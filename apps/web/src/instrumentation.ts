/**
 * Runs once when a Next.js server process starts (not during `next build`). Node.js runtime only:
 * the work lives in `instrumentation-node.ts`, imported inside the `NEXT_RUNTIME` check so the
 * edge bundle never pulls in Prisma / pg.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { registerNode } = await import('./instrumentation-node');
    await registerNode();
  }
}
