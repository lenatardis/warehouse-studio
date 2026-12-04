import { describe, expect, it } from 'vitest';
import { moveStock, pickStock } from '@/lib/stock';
import { postReceipt } from '@/lib/receipts';
import {
  createTransfer,
  deleteTransferDraft,
  receiveTransfer,
  shipTransfer,
  updateTransferDraft,
  type TransferResult,
} from '@/lib/transfers';
import {
  db,
  inDays,
  makeBranch,
  makeDraft,
  makeLot,
  makeWarehouse,
  putStock,
  stockOf,
  withCleanDatabase,
} from './helpers';

withCleanDatabase();
const code = (r: TransferResult | { ok: boolean; error?: { code: string } }) =>
  r.ok ? 'OK' : (r as { error: { code: string } }).error.code;

async function setup() {
  const w = await makeWarehouse();
  const b = await makeBranch();
  await putStock(w.l1.id, w.big.id, 30);
  const draft = await createTransfer(db, {
    fromWarehouseId: w.warehouse.id,
    toWarehouseId: b.branch.id,
    lines: [{ lotId: w.l1.id, fromCellId: w.big.id, qty: 12 }],
  });
  if (!draft.ok) throw new Error(JSON.stringify(draft));
  const line = await db.transferLine.findFirstOrThrow({ where: { transferId: draft.id } });
  return { w, b, id: draft.id, number: draft.number, lineId: line.id };
}

describe('transfer documents', () => {
  it('draft → shipped (in transit) → received, as TRANSFER_OUT / TRANSFER_IN movements', async () => {
    const { w, b, id, number, lineId } = await setup();
    expect(number).toBe('TR-0001');
    // A draft changes nothing.
    expect(await stockOf(w.l1.id, w.big.id)).toBe(30);

    expect(await shipTransfer(db, id)).toEqual({ ok: true });
    expect(await stockOf(w.l1.id, w.big.id)).toBe(18);
    expect(await stockOf(w.l1.id, b.room.id)).toBe(0); // in transit: in no cell
    expect((await db.transfer.findUniqueOrThrow({ where: { id } })).status).toBe('SHIPPED');

    expect(await receiveTransfer(db, id, { [lineId]: b.room.id })).toEqual({ ok: true });
    expect(await stockOf(w.l1.id, b.room.id)).toBe(12); // same lot, now in Lviv
    const moves = await db.movement.findMany({ where: { transferId: id }, orderBy: { id: 'asc' } });
    expect(moves.map((m) => [m.reason, m.delta])).toEqual([
      ['TRANSFER_OUT', -12],
      ['TRANSFER_IN', 12],
    ]);
    // Each step happens once.
    expect(code(await shipTransfer(db, id))).toBe('NOT_DRAFT');
    expect(code(await receiveTransfer(db, id, { [lineId]: b.room.id }))).toBe('NOT_SHIPPED');
  });

  it('numbers drafts in order, edits and deletes only drafts', async () => {
    const { w, b, id } = await setup();
    const second = await createTransfer(db, {
      fromWarehouseId: b.branch.id,
      toWarehouseId: w.warehouse.id,
      lines: [],
    });
    expect(second.ok && second.number).toBe('TR-0002');

    const edit = {
      fromWarehouseId: w.warehouse.id,
      toWarehouseId: b.branch.id,
      comment: 'two lots',
      lines: [
        { lotId: w.l1.id, fromCellId: w.big.id, qty: 5 },
        { lotId: w.l1.id, fromCellId: w.big.id, qty: 5 },
      ],
    };
    expect(await updateTransferDraft(db, id, edit)).toEqual({ ok: true });
    expect(await db.transferLine.count({ where: { transferId: id } })).toBe(2);
    await shipTransfer(db, id);
    expect(code(await updateTransferDraft(db, id, edit))).toBe('NOT_DRAFT');
    expect(code(await deleteTransferDraft(db, id))).toBe('NOT_DRAFT');
    expect(second.ok && (await deleteTransferDraft(db, second.id))).toEqual({ ok: true });
  });

  it('refuses the same warehouse, bad quantities and source cells of another warehouse', async () => {
    const { w, b } = await setup();
    const base = { fromWarehouseId: w.warehouse.id, toWarehouseId: b.branch.id };
    expect(
      code(await createTransfer(db, { ...base, toWarehouseId: w.warehouse.id, lines: [] })),
    ).toBe('SAME_WAREHOUSE');
    expect(
      await createTransfer(db, {
        ...base,
        lines: [{ lotId: w.l1.id, fromCellId: w.big.id, qty: 0 }],
      }),
    ).toEqual({ ok: false, error: { code: 'INVALID_QTY', positions: [1] } });
    expect(
      await createTransfer(db, {
        ...base,
        lines: [{ lotId: w.l1.id, fromCellId: b.room.id, qty: 1 }],
      }),
    ).toEqual({ ok: false, error: { code: 'WRONG_SOURCE', positions: [1] } });
  });

  it("won't ship more than the cell holds, or an expired lot, and then nothing moves", async () => {
    const { w, b, id } = await setup();
    await pickStock(db, { lotId: w.l1.id, cellId: w.big.id, qty: 25 }); // 5 left
    expect(await shipTransfer(db, id)).toEqual({
      ok: false,
      error: {
        code: 'INSUFFICIENT',
        lines: [{ position: 1, cell: 'A-01-01', lot: 'L1', needed: 12, available: 5 }],
      },
    });

    const old = await makeLot(w.v2.id, 'OLD', inDays(-2));
    await putStock(old.id, w.other.id, 4);
    const expired = await createTransfer(db, {
      fromWarehouseId: w.warehouse.id,
      toWarehouseId: b.branch.id,
      lines: [{ lotId: old.id, fromCellId: w.other.id, qty: 4 }],
    });
    expect(expired.ok && code(await shipTransfer(db, expired.id))).toBe('EXPIRED');
    expect(await stockOf(old.id, w.other.id)).toBe(4);
  });

  it('receiving checks the destination: a cell of that warehouse, the right storage, room', async () => {
    const { w, b, id, lineId } = await setup();
    await shipTransfer(db, id);

    expect(code(await receiveTransfer(db, id, {}))).toBe('CELL_REQUIRED');
    expect(await receiveTransfer(db, id, { [lineId]: w.other.id })).toEqual({
      ok: false,
      error: { code: 'WRONG_DESTINATION', positions: [1] },
    });
    expect(await receiveTransfer(db, id, { [lineId]: b.cold.id })).toEqual({
      ok: false,
      error: {
        code: 'STORAGE_MISMATCH',
        lines: [{ position: 1, cell: 'K-01-01', storage: 'ROOM' }],
      },
    });
    await putStock(w.l2.id, b.room.id, 10); // 10 of 20 free
    expect(await receiveTransfer(db, id, { [lineId]: b.room.id })).toEqual({
      ok: false,
      error: { code: 'OVER_CAPACITY', cells: [{ code: 'A-01-01', free: 10, incoming: 12 }] },
    });
    expect((await db.transfer.findUniqueOrThrow({ where: { id } })).status).toBe('SHIPPED');
  });
});

describe('warehouses keep their stock apart', () => {
  it("a move can't cross into another warehouse", async () => {
    const w = await makeWarehouse();
    const b = await makeBranch();
    await putStock(w.l1.id, w.big.id, 5);
    expect(
      await moveStock(db, { lotId: w.l1.id, fromCellId: w.big.id, toCellId: b.room.id, qty: 1 }),
    ).toEqual({ ok: false, error: { code: 'OTHER_WAREHOUSE', cell: 'A-01-01' } });
  });

  it('FEFO only looks at the warehouse being picked from', async () => {
    const w = await makeWarehouse();
    const b = await makeBranch();
    const soon = await makeLot(w.v1.id, 'SOON', inDays(20));
    await putStock(soon.id, b.room.id, 5); // the early lot is in Lviv
    await putStock(w.l1.id, w.big.id, 5);
    expect(code(await pickStock(db, { lotId: w.l1.id, cellId: w.big.id, qty: 1 }))).toBe('OK');
  });

  it("a receipt can't put goods into another warehouse's cell", async () => {
    const w = await makeWarehouse();
    const b = await makeBranch();
    const draft = await makeDraft(w.supplier.id, [
      { variantId: w.v1.id, cellId: w.big.id, qty: 1, unitPrice: '1' },
      { variantId: w.v1.id, cellId: b.room.id, qty: 1, unitPrice: '1' },
    ]);
    expect(await postReceipt(db, draft.id)).toEqual({
      ok: false,
      error: { code: 'WRONG_WAREHOUSE', positions: [2] },
    });
  });
});
