import { defineConfig } from 'vitest/config';

/** Integration tests get their own database, never the dev or production one. */
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5433/warehouse_test';

export default defineConfig({
  resolve: {
    alias: { '@/': new URL('./src/', import.meta.url).pathname },
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['test/unit/**/*.test.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'db',
          include: ['test/db/**/*.test.ts'],
          // One database: files run one after another; each starts from empty tables.
          fileParallelism: false,
          globalSetup: ['test/db/global-setup.ts'],
          env: { DATABASE_URL: TEST_DATABASE_URL, DIRECT_URL: TEST_DATABASE_URL },
          testTimeout: 20_000,
          hookTimeout: 60_000,
        },
      },
    ],
  },
});
