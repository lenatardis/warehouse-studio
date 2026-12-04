import { describe, expect, it } from 'vitest';
import { cancelReceipt, postReceipt } from '@/lib/receipts';
import { adjustStock, moveStock, pickStock, type StockResult } from '@/lib/stock';
import { isoDate } from '@/lib/lots';
import {
  db,
  inDays,
  makeDraft,
  makeLot,
  makeWarehouse,
  putStock,
  stockOf,
  withCleanDatabase,
} from './helpers';

withCleanDatabase();
const code = (r: StockResult) => (r.ok ? 'OK' : r.error.code);

describe('FEFO: first expired, first out', () => {
  it('refuses a pick while an earlier-expiring lot is in stock, and names it', async () => {
    const w = await makeWarehouse();
    const soon = await makeLot(w.v1.id, 'S-01', inDays(30));
    await putStock(w.l1.id, w.big.id, 10); // expires 2099
    await putStock(soon.id, w.other.id, 5);

    const r = await pickStock(db, { lotId: w.l1.id, cellId: w.big.id, qty: 1 });

    expect(r).toEqual({
      ok: false,
      error: { code: 'FEFO', lot: 'S-01', cell: 'A-01-02', expiresAt: isoDate(inDays(30)) },
    });
    expect(code(await pickStock(db, { lotId: soon.id, cellId: w.other.id, qty: 5 }))).toBe('OK');
    // Once the early lot is gone, the later one is next in line.
    expect(code(await pickStock(db, { lotId: w.l1.id, cellId: w.big.id, qty: 1 }))).toBe('OK');
  });

  it("ignores other variants' lots and lots that are already expired", async () => {
    const w = await makeWarehouse();
    const otherVariant = await makeLot(w.v2.id, 'V2-SOON', inDays(10));
    await putStock(otherVariant.id, w.other.id, 5);
    const gone = await makeLot(w.v1.id, 'OLD', inDays(-1));
    await putStock(gone.id, w.other.id, 3);
    await putStock(w.l1.id, w.big.id, 10);

    expect(code(await pickStock(db, { lotId: w.l1.id, cellId: w.big.id, qty: 1 }))).toBe('OK');
  });

  it('lots expiring the same day can be picked in any order', async () => {
    const w = await makeWarehouse();
    const twin = await makeLot(w.v1.id, 'TWIN', w.l1.expiresAt);
    await putStock(w.l1.id, w.big.id, 5);
    await putStock(twin.id, w.other.id, 5);

    expect(code(await pickStock(db, { lotId: w.l1.id, cellId: w.big.id, qty: 1 }))).toBe('OK');
    expect(code(await pickStock(db, { lotId: twin.id, cellId: w.other.id, qty: 1 }))).toBe('OK');
  });
});

describe('expired stock', () => {
  it("can't be picked, but can be moved to quarantine and written off", async () => {
    const w = await makeWarehouse();
    const old = await makeLot(w.v1.id, 'OLD', inDays(-1));
    await putStock(old.id, w.big.id, 6);

    expect(await pickStock(db, { lotId: old.id, cellId: w.big.id, qty: 1 })).toEqual({
      ok: false,
      error: { code: 'EXPIRED', expiresAt: isoDate(inDays(-1)) },
    });
    expect(
      code(
        await moveStock(db, { lotId: old.id, fromCellId: w.big.id, toCellId: w.other.id, qty: 6 }),
      ),
    ).toBe('OK');
    expect(
      code(
        await adjustStock(db, {
          lotId: old.id,
          cellId: w.other.id,
          delta: -6,
          note: 'Expired: write-off',
        }),
      ),
    ).toBe('OK');
    expect(await stockOf(old.id, w.other.id)).toBe(0);
  });

  it('a lot expiring today can still be picked', async () => {
    const w = await makeWarehouse();
    const last = await makeLot(w.v1.id, 'LAST', inDays(0));
    await putStock(last.id, w.big.id, 2);
    expect(code(await pickStock(db, { lotId: last.id, cellId: w.big.id, qty: 2 }))).toBe('OK');
  });
});

describe('storage conditions', () => {
  it('keeps room-temperature goods out of the fridge and fridge goods out of the room', async () => {
    const w = await makeWarehouse();
    await putStock(w.l1.id, w.big.id, 10);

    expect(
      await moveStock(db, { lotId: w.l1.id, fromCellId: w.big.id, toCellId: w.fridge.id, qty: 1 }),
    ).toEqual({ ok: false, error: { code: 'STORAGE_MISMATCH', cell: 'K-01-01', storage: 'ROOM' } });
    expect(
      code(await adjustStock(db, { lotId: w.l1.id, cellId: w.fridge.id, delta: 1, note: 'Found' })),
    ).toBe('STORAGE_MISMATCH');

    await db.product.update({ where: { id: w.product.id }, data: { storage: 'COLD' } });
    expect(
      code(await adjustStock(db, { lotId: w.l1.id, cellId: w.fridge.id, delta: 1, note: 'Found' })),
    ).toBe('OK');
    expect(
      code(
        await moveStock(db, {
          lotId: w.l1.id,
          fromCellId: w.fridge.id,
          toCellId: w.other.id,
          qty: 1,
        }),
      ),
    ).toBe('STORAGE_MISMATCH');
  });

  it('a receipt into the wrong cell is refused, naming the lines', async () => {
    const w = await makeWarehouse();
    const draft = await makeDraft(w.supplier.id, [
      { variantId: w.v1.id, cellId: w.big.id, qty: 1, unitPrice: '1' },
      { variantId: w.v1.id, cellId: w.fridge.id, qty: 1, unitPrice: '1' },
    ]);
    expect(await postReceipt(db, draft.id)).toEqual({
      ok: false,
      error: {
        code: 'STORAGE_MISMATCH',
        lines: [{ position: 2, cell: 'K-01-01', storage: 'ROOM' }],
      },
    });
    expect(await db.movement.count()).toBe(0);
  });
});

describe('lots on receipts', () => {
  it('posting creates a new lot, or adds to a known one', async () => {
    const w = await makeWarehouse();
    const draft = await makeDraft(w.supplier.id, [
      { variantId: w.v1.id, cellId: w.big.id, qty: 4, unitPrice: '1' }, // L1, known
      {
        variantId: w.v1.id,
        cellId: w.big.id,
        qty: 6,
        unitPrice: '1',
        lotNumber: 'NEW-7',
        expiresAt: inDays(400),
      },
    ]);

    expect(await postReceipt(db, draft.id)).toEqual({ ok: true });
    const created = await db.lot.findUniqueOrThrow({
      where: { variantId_number: { variantId: w.v1.id, number: 'NEW-7' } },
    });
    expect(isoDate(created.expiresAt)).toBe(isoDate(inDays(400)));
    expect(await stockOf(w.l1.id, w.big.id)).toBe(4);
    expect(await stockOf(created.id, w.big.id)).toBe(6);

    // Cancelling takes each lot back out of its own stock record.
    expect(await cancelReceipt(db, draft.id)).toEqual({ ok: true });
    expect(await stockOf(w.l1.id, w.big.id)).toBe(0);
    expect(await stockOf(created.id, w.big.id)).toBe(0);
  });

  it('refuses a known lot number with a different expiry date', async () => {
    const w = await makeWarehouse();
    const draft = await makeDraft(w.supplier.id, [
      { variantId: w.v1.id, cellId: w.big.id, qty: 1, unitPrice: '1', expiresAt: inDays(200) },
    ]);
    expect(await postReceipt(db, draft.id)).toEqual({
      ok: false,
      error: {
        code: 'LOT_EXPIRY_MISMATCH',
        lines: [{ position: 1, lot: 'L1', expiresAt: '2099-12-31' }],
      },
    });
  });

  it('refuses the same new lot twice on one receipt with two expiry dates', async () => {
    const w = await makeWarehouse();
    const line = { variantId: w.v2.id, cellId: w.big.id, qty: 1, unitPrice: '1', lotNumber: 'X' };
    const draft = await makeDraft(w.supplier.id, [
      { ...line, expiresAt: inDays(100) },
      { ...line, expiresAt: inDays(101) },
    ]);
    const r = await postReceipt(db, draft.id);
    expect(r.ok ? 'OK' : r.error.code).toBe('LOT_EXPIRY_MISMATCH');
    expect(await db.lot.count({ where: { number: 'X' } })).toBe(0);
  });

  it("refuses goods that have already expired, and doesn't create their lot", async () => {
    const w = await makeWarehouse();
    const draft = await makeDraft(w.supplier.id, [
      { variantId: w.v1.id, cellId: w.big.id, qty: 1, unitPrice: '1' },
      {
        variantId: w.v1.id,
        cellId: w.big.id,
        qty: 1,
        unitPrice: '1',
        lotNumber: 'OLD',
        expiresAt: inDays(-3),
      },
    ]);
    expect(await postReceipt(db, draft.id)).toEqual({
      ok: false,
      error: { code: 'EXPIRED', positions: [2] },
    });
    expect(await db.lot.count({ where: { number: 'OLD' } })).toBe(0);
  });
});
