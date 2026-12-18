import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    // Integration tests against a real PostgreSQL: the global setup creates, migrates and seeds a
    // dedicated `ordery_web_test` database (and starts the embedded server when none is running).
    globalSetup: ['test/global-setup.ts'],
    setupFiles: ['test/setup.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 240_000,
    server: {
      deps: {
        // Workspace packages ship TypeScript source.
        inline: [/@ordery\//],
      },
    },
  },
});
