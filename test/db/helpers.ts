import { afterAll, afterEach, beforeEach, expect } from 'vitest';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@/generated/prisma/client';
import { adjustStock } from '@/lib/stock';

export const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

const TABLES = [
  'RegisterSource',
  'RegisterEntry',
  'HelpChunk',
  'AssistantRequest',
  'Activity',
  'Presence',
  'Payment',
  'Movement',
  'TransferLine',
  'Transfer',
  'ReceiptLine',
  'Receipt',
  'Supplier',
  'Unit',
  'Lot',
  'Cell',
  'Warehouse',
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

/** The default lot on test receipt lines: far from expiring. */
export const LOT = 'L1';
export const FAR = new Date('2099-12-31T00:00:00Z');

/** A date `days` from today (UTC midnight), for expiry dates. */
export function inDays(days: number) {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

/**
 * A small warehouse (KYIV): one supplier, one product with two variants, each
 * with one lot ("L1", far from expiring), three room-temperature cells and one
 * fridge cell.
 */
export async function makeWarehouse() {
  const warehouse = await db.warehouse.create({
    data: { code: 'KYIV', name: 'Main', city: 'Kyiv' },
  });
  const warehouseId = warehouse.id;
  const supplier = await db.supplier.create({ data: { name: 'Test Supplier' } });
  const product = await db.product.create({
    data: {
      sku: 'PARA-TEST',
      name: 'Test paracetamol',
      variants: {
        create: [{ attributes: { strength: '500 mg' } }, { attributes: { strength: '200 mg' } }],
      },
    },
    include: { variants: { orderBy: { id: 'asc' } } },
  });
  const [big, other, small, fridge] = await Promise.all([
    db.cell.create({ data: { warehouseId, code: 'A-01-01', capacity: 100 } }),
    db.cell.create({ data: { warehouseId, code: 'A-01-02', capacity: 100 } }),
    db.cell.create({ data: { warehouseId, code: 'A-01-03', capacity: 10 } }),
    db.cell.create({ data: { warehouseId, code: 'K-01-01', capacity: 100, storage: 'COLD' } }),
  ]);
  const [v1, v2] = product.variants;
  const [l1, l2] = await Promise.all(
    [v1!, v2!].map((v) =>
      db.lot.create({ data: { variantId: v.id, number: LOT, expiresAt: FAR } }),
    ),
  );
  return {
    warehouse,
    supplier,
    product,
    v1: v1!,
    v2: v2!,
    l1: l1!,
    l2: l2!,
    big,
    other,
    small,
    fridge,
  };
}

/** A second warehouse (LVIV) with a room cell of 20 and a fridge cell. */
export async function makeBranch() {
  const branch = await db.warehouse.create({
    data: { code: 'LVIV', name: 'Branch', city: 'Lviv' },
  });
  const [room, cold] = await Promise.all([
    db.cell.create({ data: { warehouseId: branch.id, code: 'A-01-01', capacity: 20 } }),
    db.cell.create({
      data: { warehouseId: branch.id, code: 'K-01-01', capacity: 20, storage: 'COLD' },
    }),
  ]);
  return { branch, room, cold };
}

/** Another lot of a variant. */
export function makeLot(variantId: number, number: string, expiresAt: Date) {
  return db.lot.create({ data: { variantId, number, expiresAt } });
}

/** Put stock of a lot into a cell the way the app does (an ADJUST movement). */
export async function putStock(lotId: number, cellId: number, qty: number) {
  const r = await adjustStock(db, { lotId, cellId, delta: qty, note: 'Opening stock' });
  if (!r.ok) throw new Error(`putStock failed: ${JSON.stringify(r)}`);
}

export async function stockOf(lotId: number, cellId: number) {
  const unit = await db.unit.findUnique({ where: { lotId_cellId: { lotId, cellId } } });
  return unit?.qty ?? 0;
}

type Line = {
  variantId: number;
  cellId: number;
  qty: number;
  unitPrice: string;
  lotNumber?: string;
  expiresAt?: Date;
};

/** A draft receipt; `docTotal` defaults to the sum of its lines. */
export async function makeDraft(supplierId: number, lines: Line[], docTotal?: string) {
  // The receipt's warehouse: the one its first line's cell is in.
  const first = lines[0] ? await db.cell.findUnique({ where: { id: lines[0].cellId } }) : null;
  const warehouseId = first?.warehouseId ?? (await db.warehouse.findFirstOrThrow()).id;
  const total = docTotal ?? lines.reduce((s, l) => s + l.qty * Number(l.unitPrice), 0).toFixed(2);
  return db.receipt.create({
    data: {
      number: `T-${Math.random().toString(36).slice(2, 8)}`,
      date: new Date(),
      supplierId,
      warehouseId,
      docTotal: total,
      lines: {
        create: lines.map((l, i) => ({
          lotNumber: LOT,
          expiresAt: FAR,
          ...l,
          position: i + 1,
        })),
      },
    },
  });
}
