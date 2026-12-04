/**
 * Stock operations: pick, move and adjust.
 *
 * Every change of Unit.qty goes through here (or through receipts) and writes
 * a Movement in the same transaction. Locks are always taken in the same order
 * as receipt posting (cells first, by id, then stock units), so concurrent
 * operations queue up instead of deadlocking or overfilling a cell.
 *
 * Stock is kept per lot (batch) per cell. The pharmacy rules:
 * - expired stock can't be picked (only moved to quarantine or written off);
 * - FEFO: a pick must take the lot that expires first, if one is in stock in
 *   the same warehouse;
 * - goods only go into cells with their storage condition (room / cold chain);
 * - a move stays inside one warehouse: between warehouses, stock travels on a
 *   transfer document (see transfers.ts).
 */
import { randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient, Storage } from '@/generated/prisma/client';
import { isoDate, today } from './lots';

type Tx = Prisma.TransactionClient;

export type StockError =
  | { code: 'INVALID_QTY' }
  | { code: 'SAME_CELL' }
  | { code: 'NOTE_REQUIRED' }
  | { code: 'NOT_FOUND' }
  | { code: 'INSUFFICIENT'; available: number }
  | { code: 'OVER_CAPACITY'; cell: string; free: number }
  | { code: 'EXPIRED'; expiresAt: string }
  /** An earlier-expiring lot of the same variant is in stock: pick that one first. */
  | { code: 'FEFO'; lot: string; cell: string; expiresAt: string }
  | { code: 'STORAGE_MISMATCH'; cell: string; storage: Storage }
  | { code: 'OTHER_WAREHOUSE'; cell: string };

export type StockResult = { ok: true } | { ok: false; error: StockError };

const fail = (error: StockError): StockResult => ({ ok: false, error });
const isQty = (qty: number) => Number.isInteger(qty) && qty > 0 && qty <= 1_000_000;

/** Lock cells (in id order) and return their free room and storage condition. */
async function lockCells(tx: Tx, cellIds: number[]) {
  const ids = [...new Set(cellIds)].sort((a, b) => a - b);
  await tx.$queryRaw`SELECT id FROM "Cell" WHERE id = ANY(${ids}) ORDER BY id FOR UPDATE`;
  // A separate statement, so it sees stock committed while we waited for the
  // locks (each statement reads the database as of its own start).
  const rows = await tx.$queryRaw<
    { id: number; code: string; storage: Storage; warehouseId: number; free: bigint }[]
  >`
    SELECT c.id, c.code, c.storage, c."warehouseId",
           c.capacity - COALESCE((SELECT SUM(u.qty) FROM "Unit" u WHERE u."cellId" = c.id), 0) AS free
    FROM "Cell" c
    WHERE c.id = ANY(${ids})
    ORDER BY c.id`;
  return new Map(
    rows.map((r) => [
      r.id,
      { code: r.code, storage: r.storage, warehouseId: r.warehouseId, free: Number(r.free) },
    ]),
  );
}

/** A lot with what the rules need: its variant, expiry and the product's storage condition. */
async function findLot(tx: Tx, lotId: number) {
  return tx.lot.findUnique({
    where: { id: lotId },
    select: {
      id: true,
      variantId: true,
      number: true,
      expiresAt: true,
      variant: { select: { product: { select: { storage: true } } } },
    },
  });
}

/** Lock one stock unit and return it (null if that lot isn't in that cell). */
async function lockUnit(tx: Tx, lotId: number, cellId: number) {
  const rows = await tx.$queryRaw<{ id: number; qty: number }[]>`
    SELECT id, qty FROM "Unit"
    WHERE "lotId" = ${lotId} AND "cellId" = ${cellId}
    FOR UPDATE`;
  return rows[0] ?? null;
}

/**
 * The lot FEFO says to pick before this one: same variant, in stock in the
 * same warehouse, not expired, expiring strictly earlier. Null if this lot is
 * the right one.
 */
export async function earlierLot(
  tx: Tx,
  lot: { id: number; variantId: number; expiresAt: Date },
  warehouseId: number,
  now: Date = today(),
) {
  const rows = await tx.$queryRaw<{ number: string; expiresAt: Date; cell: string }[]>`
    SELECT l.number, l."expiresAt", c.code AS cell
    FROM "Unit" u
    JOIN "Lot" l ON l.id = u."lotId"
    JOIN "Cell" c ON c.id = u."cellId"
    WHERE u."variantId" = ${lot.variantId} AND u.qty > 0 AND l.id <> ${lot.id}
      AND c."warehouseId" = ${warehouseId}
      AND l."expiresAt" >= ${now}::date AND l."expiresAt" < ${lot.expiresAt}::date
    ORDER BY l."expiresAt", c.code
    LIMIT 1`;
  return rows[0] ?? null;
}

/** Take stock out of a cell (an order shipped). Refused below zero, for expired lots and against FEFO. */
export async function pickStock(
  db: PrismaClient,
  input: {
    lotId: number;
    cellId: number;
    qty: number;
    note?: string | null;
    userId?: string | null;
    actor?: string | null;
  },
): Promise<StockResult> {
  if (!isQty(input.qty)) return fail({ code: 'INVALID_QTY' });
  return db.$transaction(async (tx) => {
    const lot = await findLot(tx, input.lotId);
    const unit = lot && (await lockUnit(tx, lot.id, input.cellId));
    if (!lot || !unit) return fail({ code: 'NOT_FOUND' });
    if (unit.qty < input.qty) return fail({ code: 'INSUFFICIENT', available: unit.qty });
    const now = today();
    if (lot.expiresAt < now) return fail({ code: 'EXPIRED', expiresAt: isoDate(lot.expiresAt) });
    const cell = await tx.cell.findUniqueOrThrow({
      where: { id: input.cellId },
      select: { warehouseId: true },
    });
    const first = await earlierLot(tx, lot, cell.warehouseId, now);
    if (first)
      return fail({
        code: 'FEFO',
        lot: first.number,
        cell: first.cell,
        expiresAt: isoDate(first.expiresAt),
      });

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

/** Transfer stock between cells: two movements, one transaction. Expired lots may move (to quarantine). */
export async function moveStock(
  db: PrismaClient,
  input: {
    lotId: number;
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
    const lot = await findLot(tx, input.lotId);
    if (!lot) return fail({ code: 'NOT_FOUND' });
    const cells = await lockCells(tx, [input.fromCellId, input.toCellId]);
    const target = cells.get(input.toCellId);
    const from = cells.get(input.fromCellId);
    if (!target || !from) return fail({ code: 'NOT_FOUND' });
    if (target.warehouseId !== from.warehouseId)
      return fail({ code: 'OTHER_WAREHOUSE', cell: target.code });

    const source = await lockUnit(tx, lot.id, input.fromCellId);
    if (!source) return fail({ code: 'NOT_FOUND' });
    if (source.qty < input.qty) return fail({ code: 'INSUFFICIENT', available: source.qty });
    const storage = lot.variant.product.storage;
    if (target.storage !== storage)
      return fail({ code: 'STORAGE_MISMATCH', cell: target.code, storage });
    if (target.free < input.qty)
      return fail({ code: 'OVER_CAPACITY', cell: target.code, free: Math.max(0, target.free) });

    const dest = await tx.unit.upsert({
      where: { lotId_cellId: { lotId: lot.id, cellId: input.toCellId } },
      create: { variantId: lot.variantId, lotId: lot.id, cellId: input.toCellId, qty: input.qty },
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
    lotId: number;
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
    const lot = await findLot(tx, input.lotId);
    if (!lot) return fail({ code: 'NOT_FOUND' });
    const cells = await lockCells(tx, [input.cellId]);
    const cell = cells.get(input.cellId);
    if (!cell) return fail({ code: 'NOT_FOUND' });

    if (input.delta > 0) {
      const storage = lot.variant.product.storage;
      if (cell.storage !== storage)
        return fail({ code: 'STORAGE_MISMATCH', cell: cell.code, storage });
      if (cell.free < input.delta)
        return fail({ code: 'OVER_CAPACITY', cell: cell.code, free: Math.max(0, cell.free) });
      const unit = await tx.unit.upsert({
        where: { lotId_cellId: { lotId: lot.id, cellId: input.cellId } },
        create: { variantId: lot.variantId, lotId: lot.id, cellId: input.cellId, qty: input.delta },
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

    const unit = await lockUnit(tx, lot.id, input.cellId);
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
