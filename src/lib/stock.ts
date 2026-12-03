/**
 * Stock operations: pick, move and adjust.
 *
 * Every change of Unit.qty goes through here (or through receipts) and writes
 * a Movement in the same transaction. Locks are always taken in the same order
 * as receipt posting (cells first, by id, then stock units), so concurrent
 * operations queue up instead of deadlocking or overfilling a cell.
 */
import { randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '@/generated/prisma/client';

type Tx = Prisma.TransactionClient;

export type StockError =
  | { code: 'INVALID_QTY' }
  | { code: 'SAME_CELL' }
  | { code: 'NOTE_REQUIRED' }
  | { code: 'NOT_FOUND' }
  | { code: 'INSUFFICIENT'; available: number }
  | { code: 'OVER_CAPACITY'; cell: string; free: number };

export type StockResult = { ok: true } | { ok: false; error: StockError };

const fail = (error: StockError): StockResult => ({ ok: false, error });
const isQty = (qty: number) => Number.isInteger(qty) && qty > 0 && qty <= 1_000_000;

/** Lock cells (in id order) and return their free room. */
async function lockCells(tx: Tx, cellIds: number[]) {
  const ids = [...new Set(cellIds)].sort((a, b) => a - b);
  await tx.$queryRaw`SELECT id FROM "Cell" WHERE id = ANY(${ids}) ORDER BY id FOR UPDATE`;
  // A separate statement, so it sees stock committed while we waited for the
  // locks (each statement reads the database as of its own start).
  const rows = await tx.$queryRaw<{ id: number; code: string; free: bigint }[]>`
    SELECT c.id, c.code,
           c.capacity - COALESCE((SELECT SUM(u.qty) FROM "Unit" u WHERE u."cellId" = c.id), 0) AS free
    FROM "Cell" c
    WHERE c.id = ANY(${ids})
    ORDER BY c.id`;
  return new Map(rows.map((r) => [r.id, { code: r.code, free: Number(r.free) }]));
}

/** Lock one stock unit and return it (null if the variant isn't in that cell). */
async function lockUnit(tx: Tx, variantId: number, cellId: number) {
  const rows = await tx.$queryRaw<{ id: number; qty: number }[]>`
    SELECT id, qty FROM "Unit"
    WHERE "variantId" = ${variantId} AND "cellId" = ${cellId}
    FOR UPDATE`;
  return rows[0] ?? null;
}

/** Take stock out of a cell (an order shipped). Refused below zero. */
export async function pickStock(
  db: PrismaClient,
  input: {
    variantId: number;
    cellId: number;
    qty: number;
    note?: string | null;
    userId?: string | null;
    actor?: string | null;
  },
): Promise<StockResult> {
  if (!isQty(input.qty)) return fail({ code: 'INVALID_QTY' });
  return db.$transaction(async (tx) => {
    const unit = await lockUnit(tx, input.variantId, input.cellId);
    if (!unit) return fail({ code: 'NOT_FOUND' });
    if (unit.qty < input.qty) return fail({ code: 'INSUFFICIENT', available: unit.qty });

    await tx.unit.update({ where: { id: unit.id }, data: { qty: { decrement: input.qty } } });
    await tx.movement.create({
      data: {
        unitId: unit.id,
        delta: -input.qty,
        reason: 'PICK',
        note: input.note || null,
        createdById: input.userId ?? null,
        actor: input.actor ?? null,
      },
    });
    return { ok: true };
  });
}

/** Transfer stock between cells: two movements, one transaction. */
export async function moveStock(
  db: PrismaClient,
  input: {
    variantId: number;
    fromCellId: number;
    toCellId: number;
    qty: number;
    note?: string | null;
    userId?: string | null;
    actor?: string | null;
  },
): Promise<StockResult> {
  if (!isQty(input.qty)) return fail({ code: 'INVALID_QTY' });
  if (input.fromCellId === input.toCellId) return fail({ code: 'SAME_CELL' });
  return db.$transaction(async (tx) => {
    const cells = await lockCells(tx, [input.fromCellId, input.toCellId]);
    const target = cells.get(input.toCellId);
    if (!target || !cells.has(input.fromCellId)) return fail({ code: 'NOT_FOUND' });

    const source = await lockUnit(tx, input.variantId, input.fromCellId);
    if (!source) return fail({ code: 'NOT_FOUND' });
    if (source.qty < input.qty) return fail({ code: 'INSUFFICIENT', available: source.qty });
    if (target.free < input.qty)
      return fail({ code: 'OVER_CAPACITY', cell: target.code, free: Math.max(0, target.free) });

    const dest = await tx.unit.upsert({
      where: { variantId_cellId: { variantId: input.variantId, cellId: input.toCellId } },
      create: { variantId: input.variantId, cellId: input.toCellId, qty: input.qty },
      update: { qty: { increment: input.qty } },
      select: { id: true },
    });
    await tx.unit.update({ where: { id: source.id }, data: { qty: { decrement: input.qty } } });

    const batchId = randomUUID();
    const note = input.note || null;
    const createdById = input.userId ?? null;
    const actor = input.actor ?? null;
    await tx.movement.createMany({
      data: [
        { unitId: source.id, delta: -input.qty, reason: 'MOVE', batchId, note, createdById, actor },
        { unitId: dest.id, delta: input.qty, reason: 'MOVE', batchId, note, createdById, actor },
      ],
    });
    return { ok: true };
  });
}

/**
 * Inventory correction, up or down, with a required reason (stocktake,
 * damage…). Going up still has to fit in the cell.
 */
export async function adjustStock(
  db: PrismaClient,
  input: {
    variantId: number;
    cellId: number;
    delta: number;
    note: string;
    userId?: string | null;
    actor?: string | null;
  },
): Promise<StockResult> {
  if (!Number.isInteger(input.delta) || input.delta === 0 || !isQty(Math.abs(input.delta)))
    return fail({ code: 'INVALID_QTY' });
  const note = input.note.trim();
  if (!note) return fail({ code: 'NOTE_REQUIRED' });

  return db.$transaction(async (tx) => {
    const cells = await lockCells(tx, [input.cellId]);
    const cell = cells.get(input.cellId);
    if (!cell) return fail({ code: 'NOT_FOUND' });

    if (input.delta > 0) {
      if (cell.free < input.delta)
        return fail({ code: 'OVER_CAPACITY', cell: cell.code, free: Math.max(0, cell.free) });
      const unit = await tx.unit.upsert({
        where: { variantId_cellId: { variantId: input.variantId, cellId: input.cellId } },
        create: { variantId: input.variantId, cellId: input.cellId, qty: input.delta },
        update: { qty: { increment: input.delta } },
        select: { id: true },
      });
      await tx.movement.create({
        data: {
          unitId: unit.id,
          delta: input.delta,
          reason: 'ADJUST',
          note,
          createdById: input.userId ?? null,
          actor: input.actor ?? null,
        },
      });
      return { ok: true };
    }

    const unit = await lockUnit(tx, input.variantId, input.cellId);
    if (!unit) return fail({ code: 'NOT_FOUND' });
    if (unit.qty < -input.delta) return fail({ code: 'INSUFFICIENT', available: unit.qty });
    await tx.unit.update({ where: { id: unit.id }, data: { qty: { increment: input.delta } } });
    await tx.movement.create({
      data: {
        unitId: unit.id,
        delta: input.delta,
        reason: 'ADJUST',
        note,
        createdById: input.userId ?? null,
        actor: input.actor ?? null,
      },
    });
    return { ok: true };
  });
}
