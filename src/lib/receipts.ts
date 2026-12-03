/**
 * Posting and cancelling goods receipts.
 *
 * Both run as one database transaction: either every line changes stock and
 * writes its movement, or nothing changes. Rows that the checks depend on are
 * locked first (`FOR UPDATE`), so two people posting into the same cell at the
 * same moment can't both squeeze past the capacity check.
 *
 * The functions take the Prisma client as an argument, so scripts and tests can
 * use their own client.
 */
import { Prisma, type PrismaClient } from '@/generated/prisma/client';
import { centsToString, sumLinesCents, toCents, type DecimalLike } from './money';

type Tx = Prisma.TransactionClient;

export type PostError =
  | { code: 'NOT_FOUND' }
  | { code: 'NOT_DRAFT'; status: string }
  | { code: 'STALE' }
  | { code: 'NO_LINES' }
  | { code: 'TOTAL_MISMATCH'; docTotal: string; linesTotal: string; difference: string }
  | {
      code: 'OVER_CAPACITY';
      cells: {
        cellId: number;
        code: string;
        capacity: number;
        current: number;
        incoming: number;
      }[];
    };

export type CancelError =
  | { code: 'NOT_FOUND' }
  | { code: 'NOT_POSTED'; status: string }
  | { code: 'HAS_PAYMENTS' }
  | {
      code: 'ALREADY_PICKED';
      units: { variantId: number; cellCode: string; needed: number; available: number }[];
    };

export type Result<E> = { ok: true } | { ok: false; error: E };

/** Lock the receipt row for the rest of the transaction and read its status and version. */
async function lockReceiptRow(tx: Tx, id: number) {
  const rows = await tx.$queryRaw<{ status: string; updatedAt: Date }[]>`
    SELECT status::text AS status, "updatedAt" FROM "Receipt" WHERE id = ${id} FOR UPDATE`;
  return rows[0] ?? null;
}

async function lockReceipt(tx: Tx, id: number) {
  return (await lockReceiptRow(tx, id))?.status ?? null;
}

/**
 * A draft's version is its `updatedAt`. The editor sends the version it
 * loaded; if the draft changed since (someone else saved it), the write is
 * refused instead of silently overwriting their changes.
 */
const sameVersion = (current: Date, seen: Date) => current.getTime() === seen.getTime();

export type UpdateDraftError =
  { code: 'NOT_FOUND' } | { code: 'NOT_DRAFT'; status: string } | { code: 'STALE' };

export type DraftLine = {
  position: number;
  variantId: number;
  cellId: number;
  qty: number;
  unitPrice: string;
};

/** Replace a draft's header and lines, if nobody changed it since `version`. */
export async function updateDraft(
  db: PrismaClient,
  input: {
    id: number;
    version: Date;
    header: Omit<Prisma.ReceiptUncheckedUpdateInput, 'id' | 'status' | 'createdById' | 'lines'>;
    lines: DraftLine[];
  },
): Promise<{ ok: true; version: Date } | { ok: false; error: UpdateDraftError }> {
  return db.$transaction(async (tx) => {
    const row = await lockReceiptRow(tx, input.id);
    if (!row) return { ok: false, error: { code: 'NOT_FOUND' } };
    if (row.status !== 'DRAFT')
      return { ok: false, error: { code: 'NOT_DRAFT', status: row.status } };
    if (!sameVersion(row.updatedAt, input.version)) return { ok: false, error: { code: 'STALE' } };

    await tx.receiptLine.deleteMany({ where: { receiptId: input.id } });
    const saved = await tx.receipt.update({
      where: { id: input.id },
      data: { ...input.header, lines: { create: input.lines } },
      select: { updatedAt: true },
    });
    return { ok: true, version: saved.updatedAt };
  });
}

/** Totals check, shared by "Check totals" in the editor and by posting. */
export function checkTotals(
  docTotal: DecimalLike,
  lines: { qty: number; unitPrice: DecimalLike }[],
) {
  const doc = toCents(docTotal);
  const linesCents = sumLinesCents(lines);
  return {
    ok: doc === linesCents,
    docTotal: centsToString(doc),
    linesTotal: centsToString(linesCents),
    difference: centsToString(doc - linesCents),
  };
}

/**
 * `userId`: who posts it, recorded on each movement. `version`: the draft as
 * the person saw it; if it changed since, posting is refused (STALE), so
 * nobody posts lines they haven't seen.
 */
export async function postReceipt(
  db: PrismaClient,
  receiptId: number,
  userId: string | null = null,
  version?: Date,
  actor: string | null = null,
): Promise<Result<PostError>> {
  return db.$transaction(async (tx): Promise<Result<PostError>> => {
    const row = await lockReceiptRow(tx, receiptId);
    if (!row) return { ok: false, error: { code: 'NOT_FOUND' } };
    const { status } = row;
    if (status !== 'DRAFT') return { ok: false, error: { code: 'NOT_DRAFT', status } };
    if (version && !sameVersion(row.updatedAt, version))
      return { ok: false, error: { code: 'STALE' } };

    const receipt = await tx.receipt.findUniqueOrThrow({
      where: { id: receiptId },
      select: {
        docTotal: true,
        lines: {
          orderBy: { position: 'asc' },
          select: { variantId: true, cellId: true, qty: true, unitPrice: true },
        },
      },
    });
    if (receipt.lines.length === 0) return { ok: false, error: { code: 'NO_LINES' } };

    const totals = checkTotals(receipt.docTotal, receipt.lines);
    if (!totals.ok) {
      const { docTotal, linesTotal, difference } = totals;
      return { ok: false, error: { code: 'TOTAL_MISMATCH', docTotal, linesTotal, difference } };
    }

    // Lock the target cells in id order (a fixed order avoids deadlocks), then
    // check that current stock + everything this receipt brings still fits.
    const incoming = new Map<number, number>();
    for (const line of receipt.lines) {
      incoming.set(line.cellId, (incoming.get(line.cellId) ?? 0) + line.qty);
    }
    const cellIds = [...incoming.keys()].sort((a, b) => a - b);
    await tx.$queryRaw`
      SELECT id FROM "Cell" WHERE id IN (${Prisma.join(cellIds)}) ORDER BY id FOR UPDATE`;
    // Read the stock in a separate statement, AFTER the locks are held: a
    // statement sees the database as it was when the statement started, so
    // summing in the locking query would miss stock that a concurrent
    // operation committed while we waited for its lock.
    const cells = await tx.$queryRaw<
      { id: number; code: string; capacity: number; current: bigint }[]
    >`
      SELECT c.id, c.code, c.capacity,
             COALESCE((SELECT SUM(u.qty) FROM "Unit" u WHERE u."cellId" = c.id), 0) AS current
      FROM "Cell" c
      WHERE c.id IN (${Prisma.join(cellIds)})
      ORDER BY c.id`;

    const over = cells
      .map((c) => ({
        cellId: c.id,
        code: c.code,
        capacity: c.capacity,
        current: Number(c.current),
        incoming: incoming.get(c.id) ?? 0,
      }))
      .filter((c) => c.current + c.incoming > c.capacity);
    if (over.length > 0) return { ok: false, error: { code: 'OVER_CAPACITY', cells: over } };

    for (const line of receipt.lines) {
      const unit = await tx.unit.upsert({
        where: { variantId_cellId: { variantId: line.variantId, cellId: line.cellId } },
        create: { variantId: line.variantId, cellId: line.cellId, qty: line.qty },
        update: { qty: { increment: line.qty } },
        select: { id: true },
      });
      await tx.movement.create({
        data: {
          unitId: unit.id,
          delta: line.qty,
          reason: 'RECEIPT',
          receiptId,
          createdById: userId,
          actor,
        },
      });
    }

    await tx.receipt.update({
      where: { id: receiptId },
      data: { status: 'POSTED', postedAt: new Date() },
    });
    return { ok: true };
  });
}

/**
 * Cancel a posted receipt: write a RECEIPT_REVERSAL movement per line and take
 * the stock back out. Refused if some of that stock has already left the cell.
 */
export async function cancelReceipt(
  db: PrismaClient,
  receiptId: number,
  userId: string | null = null,
  actor: string | null = null,
): Promise<Result<CancelError>> {
  return db.$transaction(async (tx): Promise<Result<CancelError>> => {
    const status = await lockReceipt(tx, receiptId);
    if (status === null) return { ok: false, error: { code: 'NOT_FOUND' } };
    if (status !== 'POSTED') return { ok: false, error: { code: 'NOT_POSTED', status } };
    // A paid (or partly paid) receipt is settled with the supplier: remove the
    // payments first if the delivery really has to be cancelled.
    if ((await tx.payment.count({ where: { receiptId } })) > 0)
      return { ok: false, error: { code: 'HAS_PAYMENTS' } };

    const lines = await tx.receiptLine.findMany({
      where: { receiptId },
      orderBy: { position: 'asc' },
      select: { variantId: true, cellId: true, qty: true, cell: { select: { code: true } } },
    });

    // The same variant can sit on several lines into the same cell: sum per unit.
    const needed = new Map<
      string,
      { variantId: number; cellId: number; code: string; qty: number }
    >();
    for (const l of lines) {
      const key = `${l.variantId}/${l.cellId}`;
      const entry = needed.get(key) ?? {
        variantId: l.variantId,
        cellId: l.cellId,
        code: l.cell.code,
        qty: 0,
      };
      entry.qty += l.qty;
      needed.set(key, entry);
    }

    const short: { variantId: number; cellCode: string; needed: number; available: number }[] = [];
    const unitIds = new Map<string, number>();
    for (const [key, n] of [...needed].sort(([a], [b]) => a.localeCompare(b))) {
      const rows = await tx.$queryRaw<{ id: number; qty: number }[]>`
        SELECT id, qty FROM "Unit"
        WHERE "variantId" = ${n.variantId} AND "cellId" = ${n.cellId}
        FOR UPDATE`;
      const unit = rows[0];
      const available = unit?.qty ?? 0;
      if (!unit || available < n.qty) {
        short.push({ variantId: n.variantId, cellCode: n.code, needed: n.qty, available });
      } else {
        unitIds.set(key, unit.id);
      }
    }
    if (short.length > 0) return { ok: false, error: { code: 'ALREADY_PICKED', units: short } };

    for (const [key, n] of needed) {
      const unitId = unitIds.get(key)!;
      await tx.unit.update({ where: { id: unitId }, data: { qty: { decrement: n.qty } } });
      await tx.movement.create({
        data: {
          unitId,
          delta: -n.qty,
          reason: 'RECEIPT_REVERSAL',
          receiptId,
          createdById: userId,
          actor,
        },
      });
    }

    await tx.receipt.update({
      where: { id: receiptId },
      data: { status: 'CANCELLED', cancelledAt: new Date() },
    });
    return { ok: true };
  });
}
