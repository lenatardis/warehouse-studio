import { execFileSync } from 'node:child_process';

/** Bring the test database up to the latest migration (each test then empties the tables). */
export default function setup() {
  const url =
    process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5433/warehouse_test';
  const { hostname, pathname } = new URL(url);
  if (!['localhost', '127.0.0.1'].includes(hostname) || !pathname.endsWith('_test'))
    throw new Error(
      `Refusing to use "${hostname}${pathname}": tests need a local *_test database.`,
    );
  execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
    env: { ...process.env, DIRECT_URL: url, DATABASE_URL: url },
    stdio: 'pipe',
  });
}
