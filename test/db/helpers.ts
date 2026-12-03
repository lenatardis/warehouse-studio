import { afterAll, afterEach, beforeEach, expect } from 'vitest';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@/generated/prisma/client';
import { adjustStock } from '@/lib/stock';

export const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

const TABLES = [
  'Activity',
  'Presence',
  'Payment',
  'Movement',
  'ReceiptLine',
  'Receipt',
  'Supplier',
  'Unit',
  'Cell',
  'Variant',
  'Product',
  'Session',
  'Account',
  'User',
];

/**
 * Register per-test hooks: every test starts from empty tables, and after it
 * the ledger must still explain every stock quantity.
 */
export function withCleanDatabase() {
  beforeEach(async () => {
    await db.$executeRawUnsafe(
      `TRUNCATE ${TABLES.map((t) => `"${t}"`).join(', ')} RESTART IDENTITY CASCADE`,
    );
  });
  afterEach(async () => {
    const drift = await db.$queryRaw<{ n: bigint }[]>`
      SELECT COUNT(*) AS n FROM "Unit" u
      WHERE u.qty <> (SELECT COALESCE(SUM(delta), 0) FROM "Movement" m WHERE m."unitId" = u.id)`;
    expect(drift[0]?.n, 'every Unit.qty equals the sum of its movements').toBe(0n);
  });
  afterAll(() => db.$disconnect());
}

/** A small warehouse: one supplier, one product with two variants, three cells. */
export async function makeWarehouse() {
  const supplier = await db.supplier.create({ data: { name: 'Test Supplier' } });
  const product = await db.product.create({
    data: {
      sku: 'RES-TEST',
      name: 'Test resistor',
      variants: {
        create: [{ attributes: { package: '0805' } }, { attributes: { package: '1206' } }],
      },
    },
    include: { variants: { orderBy: { id: 'asc' } } },
  });
  const [big, other, small] = await Promise.all([
    db.cell.create({ data: { code: 'A-01-01', capacity: 100 } }),
    db.cell.create({ data: { code: 'A-01-02', capacity: 100 } }),
    db.cell.create({ data: { code: 'A-01-03', capacity: 10 } }),
  ]);
  const [v1, v2] = product.variants;
  return { supplier, product, v1: v1!, v2: v2!, big, other, small };
}

/** Put stock into a cell the way the app does (an ADJUST movement). */
export async function putStock(variantId: number, cellId: number, qty: number) {
  const r = await adjustStock(db, { variantId, cellId, delta: qty, note: 'Opening stock' });
  if (!r.ok) throw new Error(`putStock failed: ${JSON.stringify(r)}`);
}

export async function stockOf(variantId: number, cellId: number) {
  const unit = await db.unit.findUnique({ where: { variantId_cellId: { variantId, cellId } } });
  return unit?.qty ?? 0;
}

type Line = { variantId: number; cellId: number; qty: number; unitPrice: string };

/** A draft receipt; `docTotal` defaults to the sum of its lines. */
export async function makeDraft(supplierId: number, lines: Line[], docTotal?: string) {
  const total = docTotal ?? lines.reduce((s, l) => s + l.qty * Number(l.unitPrice), 0).toFixed(2);
  return db.receipt.create({
    data: {
      number: `T-${Math.random().toString(36).slice(2, 8)}`,
      date: new Date(),
      supplierId,
      docTotal: total,
      lines: { create: lines.map((l, i) => ({ ...l, position: i + 1 })) },
    },
  });
}
