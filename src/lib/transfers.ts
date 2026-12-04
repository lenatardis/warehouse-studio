/**
 * Transfers: moving stock from one warehouse to another.
 *
 *   DRAFT → SHIPPED → RECEIVED
 *
 * A draft changes nothing. Shipping takes every line's lot out of its source
 * cell (TRANSFER_OUT movements): from then until it's received, that stock is
 * "in transit", counted on the transfer and in no cell. Receiving puts each
 * line into a cell of the destination warehouse, chosen when the goods arrive
 * (TRANSFER_IN movements). Each step is one transaction, with the same lock
 * order as everything else: the document, then cells by id, then stock units.
 *
 * Lots travel unchanged, so FEFO and expiry dates keep working at the other end.
 */
import { Prisma, type PrismaClient, type Storage } from '@/generated/prisma/client';
import { isoDate, today } from './lots';

type Tx = Prisma.TransactionClient;

export type TransferError =
  | { code: 'NOT_FOUND' }
  | { code: 'NOT_DRAFT'; status: string }
  | { code: 'NOT_SHIPPED'; status: string }
  | { code: 'SAME_WAREHOUSE' }
  | { code: 'NO_LINES' }
  | { code: 'INVALID_QTY'; positions: number[] }
  /** Source cells that aren't in the warehouse the transfer leaves from. */
  | { code: 'WRONG_SOURCE'; positions: number[] }
  | {
      code: 'INSUFFICIENT';
      lines: { position: number; cell: string; lot: string; needed: number; available: number }[];
    }
  | { code: 'EXPIRED'; lines: { position: number; lot: string; expiresAt: string }[] }
  /** Lines without a destination cell when receiving. */
  | { code: 'CELL_REQUIRED'; positions: number[] }
  | { code: 'WRONG_DESTINATION'; positions: number[] }
  | { code: 'STORAGE_MISMATCH'; lines: { position: number; cell: string; storage: Storage }[] }
  | { code: 'OVER_CAPACITY'; cells: { code: string; free: number; incoming: number }[] };

export type TransferResult<T = object> = ({ ok: true } & T) | { ok: false; error: TransferError };

const fail = (error: TransferError) => ({ ok: false as const, error });

export type TransferLineInput = { lotId: number; fromCellId: number; qty: number };

export type TransferDraftInput = {
  fromWarehouseId: number;
  toWarehouseId: number;
  comment?: string | null;
  lines: TransferLineInput[];
  userId?: string | null;
  actor?: string | null;
};

const isQty = (qty: number) => Number.isInteger(qty) && qty > 0 && qty <= 1_000_000;

/** Lock the transfer row and read its status. */
async function lockTransfer(tx: Tx, id: number) {
  const rows = await tx.$queryRaw<{ status: string }[]>`
    SELECT status::text AS status FROM "Transfer" WHERE id = ${id} FOR UPDATE`;
  return rows[0]?.status ?? null;
}

/** Checks a draft's lines can pass before saving: quantities and source warehouse. */
async function checkDraft(tx: Tx, input: TransferDraftInput) {
  if (input.fromWarehouseId === input.toWarehouseId) return fail({ code: 'SAME_WAREHOUSE' });
  const badQty = input.lines.flatMap((l, i) => (isQty(l.qty) ? [] : [i + 1]));
  if (badQty.length > 0) return fail({ code: 'INVALID_QTY', positions: badQty });
  const cells = await tx.cell.findMany({
    where: { id: { in: input.lines.map((l) => l.fromCellId) } },
    select: { id: true, warehouseId: true },
  });
  const warehouseOf = new Map(cells.map((c) => [c.id, c.warehouseId]));
  const wrong = input.lines.flatMap((l, i) =>
    warehouseOf.get(l.fromCellId) === input.fromWarehouseId ? [] : [i + 1],
  );
  if (wrong.length > 0) return fail({ code: 'WRONG_SOURCE', positions: wrong });
  return null;
}

const lineRows = (lines: TransferLineInput[]) =>
  lines.map((l, i) => ({ position: i + 1, lotId: l.lotId, fromCellId: l.fromCellId, qty: l.qty }));

/** Create a draft. Its number is the next in sequence, e.g. TR-0007. */
export async function createTransfer(
  db: PrismaClient,
  input: TransferDraftInput,
): Promise<TransferResult<{ id: number; number: string }>> {
  return db.$transaction(async (tx) => {
    const problem = await checkDraft(tx, input);
    if (problem) return problem;
    // Numbers are handed out one at a time, so two drafts never get the same one.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('transfer-number'))`;
    const count = await tx.transfer.count();
    const number = `TR-${String(count + 1).padStart(4, '0')}`;
    const created = await tx.transfer.create({
      data: {
        number,
        fromWarehouseId: input.fromWarehouseId,
        toWarehouseId: input.toWarehouseId,
        comment: input.comment || null,
        createdById: input.userId ?? null,
        actor: input.actor ?? null,
        lines: { create: lineRows(input.lines) },
      },
      select: { id: true, number: true },
    });
    return { ok: true as const, ...created };
  });
}

/** Replace a draft's warehouses, comment and lines. */
export async function updateTransferDraft(
  db: PrismaClient,
  id: number,
  input: TransferDraftInput,
): Promise<TransferResult> {
  return db.$transaction(async (tx) => {
    const status = await lockTransfer(tx, id);
    if (status === null) return fail({ code: 'NOT_FOUND' });
    if (status !== 'DRAFT') return fail({ code: 'NOT_DRAFT', status });
    const problem = await checkDraft(tx, input);
    if (problem) return problem;
    await tx.transferLine.deleteMany({ where: { transferId: id } });
    await tx.transfer.update({
      where: { id },
      data: {
        fromWarehouseId: input.fromWarehouseId,
        toWarehouseId: input.toWarehouseId,
        comment: input.comment || null,
        lines: { create: lineRows(input.lines) },
      },
    });
    return { ok: true as const };
  });
}

/** Delete a draft (it never touched stock). */
export async function deleteTransferDraft(db: PrismaClient, id: number): Promise<TransferResult> {
  return db.$transaction(async (tx) => {
    const status = await lockTransfer(tx, id);
    if (status === null) return fail({ code: 'NOT_FOUND' });
    if (status !== 'DRAFT') return fail({ code: 'NOT_DRAFT', status });
    await tx.transfer.delete({ where: { id } });
    return { ok: true as const };
  });
}

/**
 * Ship: take every line out of its source cell. Refused if any line is short
 * or its lot has expired (expired goods don't travel), and then nothing moves.
 */
export async function shipTransfer(
  db: PrismaClient,
  id: number,
  userId: string | null = null,
  actor: string | null = null,
): Promise<TransferResult> {
  return db.$transaction(async (tx) => {
    const status = await lockTransfer(tx, id);
    if (status === null) return fail({ code: 'NOT_FOUND' });
    if (status !== 'DRAFT') return fail({ code: 'NOT_DRAFT', status });

    const transfer = await tx.transfer.findUniqueOrThrow({
      where: { id },
      select: {
        fromWarehouseId: true,
        lines: {
          orderBy: { position: 'asc' },
          select: {
            position: true,
            lotId: true,
            fromCellId: true,
            qty: true,
            lot: { select: { number: true, expiresAt: true } },
            fromCell: { select: { code: true, warehouseId: true } },
          },
        },
      },
    });
    const { lines } = transfer;
    if (lines.length === 0) return fail({ code: 'NO_LINES' });
    const wrong = lines.filter((l) => l.fromCell.warehouseId !== transfer.fromWarehouseId);
    if (wrong.length > 0)
      return fail({ code: 'WRONG_SOURCE', positions: wrong.map((l) => l.position) });

    const now = today();
    const expired = lines.filter((l) => l.lot.expiresAt < now);
    if (expired.length > 0)
      return fail({
        code: 'EXPIRED',
        lines: expired.map((l) => ({
          position: l.position,
          lot: l.lot.number,
          expiresAt: isoDate(l.lot.expiresAt),
        })),
      });

    // The same lot can leave the same cell on several lines: sum per stock unit.
    const needed = new Map<string, { lotId: number; cellId: number; qty: number }>();
    for (const l of lines) {
      const key = `${l.lotId}/${l.fromCellId}`;
      const n = needed.get(key) ?? { lotId: l.lotId, cellId: l.fromCellId, qty: 0 };
      n.qty += l.qty;
      needed.set(key, n);
    }
    const keys = [...needed.keys()].sort();
    const units = new Map<string, { id: number; qty: number }>();
    for (const key of keys) {
      const n = needed.get(key)!;
      const rows = await tx.$queryRaw<{ id: number; qty: number }[]>`
        SELECT id, qty FROM "Unit" WHERE "lotId" = ${n.lotId} AND "cellId" = ${n.cellId}
        FOR UPDATE`;
      if (rows[0]) units.set(key, rows[0]);
    }
    const short = lines.flatMap((l) => {
      const key = `${l.lotId}/${l.fromCellId}`;
      const available = units.get(key)?.qty ?? 0;
      return available < needed.get(key)!.qty
        ? [
            {
              position: l.position,
              cell: l.fromCell.code,
              lot: l.lot.number,
              needed: needed.get(key)!.qty,
              available,
            },
          ]
        : [];
    });
    if (short.length > 0) return fail({ code: 'INSUFFICIENT', lines: short });

    for (const l of lines) {
      const unit = units.get(`${l.lotId}/${l.fromCellId}`)!;
      await tx.unit.update({ where: { id: unit.id }, data: { qty: { decrement: l.qty } } });
      await tx.movement.create({
        data: {
          unitId: unit.id,
          delta: -l.qty,
          reason: 'TRANSFER_OUT',
          transferId: id,
          createdById: userId,
          actor,
        },
      });
    }
    await tx.transfer.update({
      where: { id },
      data: { status: 'SHIPPED', shippedAt: new Date() },
    });
    return { ok: true as const };
  });
}

/**
 * Receive: put each line into the destination cell chosen for it (`cells`:
 * transfer line id → cell id). Every line needs a cell of the destination
 * warehouse, with the product's storage condition and room for everything
 * this transfer brings.
 */
export async function receiveTransfer(
  db: PrismaClient,
  id: number,
  cells: Record<number, number>,
  userId: string | null = null,
  actor: string | null = null,
): Promise<TransferResult> {
  return db.$transaction(async (tx) => {
    const status = await lockTransfer(tx, id);
    if (status === null) return fail({ code: 'NOT_FOUND' });
    if (status !== 'SHIPPED') return fail({ code: 'NOT_SHIPPED', status });

    const transfer = await tx.transfer.findUniqueOrThrow({
      where: { id },
      select: {
        toWarehouseId: true,
        lines: {
          orderBy: { position: 'asc' },
          select: {
            id: true,
            position: true,
            lotId: true,
            qty: true,
            lot: {
              select: {
                variantId: true,
                variant: { select: { product: { select: { storage: true } } } },
              },
            },
          },
        },
      },
    });
    const lines = transfer.lines.map((l) => ({ ...l, toCellId: cells[l.id] }));
    const missing = lines.filter((l) => !l.toCellId).map((l) => l.position);
    if (missing.length > 0) return fail({ code: 'CELL_REQUIRED', positions: missing });

    const targetIds = [...new Set(lines.map((l) => l.toCellId!))].sort((a, b) => a - b);
    await tx.$queryRaw`
      SELECT id FROM "Cell" WHERE id IN (${Prisma.join(targetIds)}) ORDER BY id FOR UPDATE`;
    const targets = await tx.$queryRaw<
      { id: number; code: string; warehouseId: number; storage: Storage; free: bigint }[]
    >`
      SELECT c.id, c.code, c."warehouseId", c.storage,
             c.capacity - COALESCE((SELECT SUM(u.qty) FROM "Unit" u WHERE u."cellId" = c.id), 0) AS free
      FROM "Cell" c WHERE c.id IN (${Prisma.join(targetIds)})`;
    const target = new Map(targets.map((c) => [c.id, c]));

    const elsewhere = lines.filter(
      (l) => target.get(l.toCellId!)?.warehouseId !== transfer.toWarehouseId,
    );
    if (elsewhere.length > 0)
      return fail({ code: 'WRONG_DESTINATION', positions: elsewhere.map((l) => l.position) });
    const wrongStorage = lines.filter(
      (l) => target.get(l.toCellId!)!.storage !== l.lot.variant.product.storage,
    );
    if (wrongStorage.length > 0)
      return fail({
        code: 'STORAGE_MISMATCH',
        lines: wrongStorage.map((l) => ({
          position: l.position,
          cell: target.get(l.toCellId!)!.code,
          storage: l.lot.variant.product.storage,
        })),
      });
    const incoming = new Map<number, number>();
    for (const l of lines) incoming.set(l.toCellId!, (incoming.get(l.toCellId!) ?? 0) + l.qty);
    const over = [...incoming]
      .map(([cellId, qty]) => {
        const c = target.get(cellId)!;
        return { code: c.code, free: Math.max(0, Number(c.free)), incoming: qty };
      })
      .filter((c) => c.incoming > c.free);
    if (over.length > 0) return fail({ code: 'OVER_CAPACITY', cells: over });

    for (const l of lines) {
      const unit = await tx.unit.upsert({
        where: { lotId_cellId: { lotId: l.lotId, cellId: l.toCellId! } },
        create: { variantId: l.lot.variantId, lotId: l.lotId, cellId: l.toCellId!, qty: l.qty },
        update: { qty: { increment: l.qty } },
        select: { id: true },
      });
      await tx.transferLine.update({ where: { id: l.id }, data: { toCellId: l.toCellId! } });
      await tx.movement.create({
        data: {
          unitId: unit.id,
          delta: l.qty,
          reason: 'TRANSFER_IN',
          transferId: id,
          createdById: userId,
          actor,
        },
      });
    }
    await tx.transfer.update({
      where: { id },
      data: { status: 'RECEIVED', receivedAt: new Date() },
    });
    return { ok: true as const };
  });
}
