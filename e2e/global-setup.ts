import { execFileSync } from 'node:child_process';
import { PrismaPg } from '@prisma/adapter-pg';
import { hashPassword } from 'better-auth/crypto';
import { PrismaClient } from '../src/generated/prisma/client';
import { DEMO_USER } from '../src/lib/demo';

/** A tiny, known warehouse in the test database, plus the demo account. */
export default async function setup() {
  const url =
    process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5433/warehouse_test';
  const { hostname, pathname } = new URL(url);
  if (!['localhost', '127.0.0.1'].includes(hostname) || !pathname.endsWith('_test'))
    throw new Error(`Refusing to use "${hostname}${pathname}": e2e needs a local *_test database.`);

  execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
    env: { ...process.env, DIRECT_URL: url, DATABASE_URL: url },
    stdio: 'pipe',
  });

  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  try {
    await db.$executeRawUnsafe(
      'TRUNCATE "Activity", "Presence", "Payment", "Movement", "ReceiptLine", "Receipt", "Supplier", "Unit", "Lot", "Cell", "Variant", "Product", "Session", "Account", "User" RESTART IDENTITY CASCADE',
    );
    await db.supplier.create({ data: { name: 'E2E Pharma' } });
    await db.product.create({
      data: {
        sku: 'E2E-PARA',
        name: 'E2E paracetamol',
        variants: { create: [{ attributes: { strength: '500 mg' } }] },
      },
    });
    await db.cell.createMany({
      data: [
        { code: 'E-01-01', capacity: 100 },
        { code: 'E-01-02', capacity: 100 },
      ],
    });
    await db.user.create({
      data: {
        id: 'demo',
        name: DEMO_USER.name,
        email: DEMO_USER.email,
        emailVerified: true,
        accounts: {
          create: {
            id: 'demo-credential',
            accountId: 'demo',
            providerId: 'credential',
            password: await hashPassword(DEMO_USER.password),
          },
        },
      },
    });
  } finally {
    await db.$disconnect();
  }
}
