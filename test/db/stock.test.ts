import { describe, expect, it } from 'vitest';
import { adjustStock, moveStock, pickStock, type StockResult } from '@/lib/stock';
import { db, makeWarehouse, putStock, stockOf, withCleanDatabase } from './helpers';

withCleanDatabase();
const code = (r: StockResult) => (r.ok ? 'OK' : r.error.code);

describe('pick', () => {
  it('takes stock out and writes a PICK movement with its note and author', async () => {
    const w = await makeWarehouse();
    await putStock(w.v1.id, w.big.id, 20);
    const user = await db.user.create({
      data: { id: 'u1', name: 'Keeper', email: 'k@example.com' },
    });

    const r = await pickStock(db, {
      variantId: w.v1.id,
      cellId: w.big.id,
      qty: 5,
      note: 'SO-1',
      userId: user.id,
    });

    expect(r).toEqual({ ok: true });
    expect(await stockOf(w.v1.id, w.big.id)).toBe(15);
    const last = await db.movement.findFirstOrThrow({ orderBy: { id: 'desc' } });
    expect(last).toMatchObject({ reason: 'PICK', delta: -5, note: 'SO-1', createdById: 'u1' });
  });

  it('never goes below zero, and changes nothing when refused', async () => {
    const w = await makeWarehouse();
    await putStock(w.v1.id, w.big.id, 20);
    const before = await db.movement.count();

    const r = await pickStock(db, { variantId: w.v1.id, cellId: w.big.id, qty: 21 });

    expect(r).toEqual({ ok: false, error: { code: 'INSUFFICIENT', available: 20 } });
    expect(await stockOf(w.v1.id, w.big.id)).toBe(20);
    expect(await db.movement.count()).toBe(before);
  });

  it('refuses zero, negative and fractional quantities', async () => {
    const w = await makeWarehouse();
    await putStock(w.v1.id, w.big.id, 20);
    for (const qty of [0, -1, 1.5])
      expect(code(await pickStock(db, { variantId: w.v1.id, cellId: w.big.id, qty }))).toBe(
        'INVALID_QTY',
      );
  });

  it('refuses a variant that is not in the cell', async () => {
    const w = await makeWarehouse();
    expect(code(await pickStock(db, { variantId: w.v1.id, cellId: w.big.id, qty: 1 }))).toBe(
      'NOT_FOUND',
    );
  });

  it('two picks racing for the same stock: exactly one wins', async () => {
    const w = await makeWarehouse();
    await putStock(w.v1.id, w.big.id, 5);

    const results = await Promise.all([
      pickStock(db, { variantId: w.v1.id, cellId: w.big.id, qty: 3 }),
      pickStock(db, { variantId: w.v1.id, cellId: w.big.id, qty: 3 }),
    ]);

    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await stockOf(w.v1.id, w.big.id)).toBe(2);
  });
});

describe('move', () => {
  it('moves stock as two MOVE movements that share a batch and sum to zero', async () => {
    const w = await makeWarehouse();
    await putStock(w.v1.id, w.big.id, 20);

    const r = await moveStock(db, {
      variantId: w.v1.id,
      fromCellId: w.big.id,
      toCellId: w.other.id,
      qty: 4,
      note: 'Re-slotting',
    });

    expect(r).toEqual({ ok: true });
    expect(await stockOf(w.v1.id, w.big.id)).toBe(16);
    expect(await stockOf(w.v1.id, w.other.id)).toBe(4);
    const pair = await db.movement.findMany({ where: { reason: 'MOVE' } });
    expect(pair).toHaveLength(2);
    expect(pair[0]!.batchId).toBeTruthy();
    expect(pair[0]!.batchId).toBe(pair[1]!.batchId);
    expect(pair[0]!.delta + pair[1]!.delta).toBe(0);
  });

  it('refuses the same cell, more than the source holds, and a full target', async () => {
    const w = await makeWarehouse();
    await putStock(w.v1.id, w.big.id, 20);
    await putStock(w.v2.id, w.small.id, 8); // 2 free

    const move = (toCellId: number, qty: number) =>
      moveStock(db, { variantId: w.v1.id, fromCellId: w.big.id, toCellId, qty });

    expect(code(await move(w.big.id, 1))).toBe('SAME_CELL');
    expect(code(await move(w.other.id, 21))).toBe('INSUFFICIENT');
    expect(await move(w.small.id, 3)).toEqual({
      ok: false,
      error: { code: 'OVER_CAPACITY', cell: 'A-01-03', free: 2 },
    });
    expect(await move(w.small.id, 2)).toEqual({ ok: true });
  });

  it('is all or nothing: a refused move leaves both cells untouched', async () => {
    const w = await makeWarehouse();
    await putStock(w.v1.id, w.big.id, 20);
    await putStock(w.v2.id, w.small.id, 10);
    const before = await db.movement.count();

    await moveStock(db, { variantId: w.v1.id, fromCellId: w.big.id, toCellId: w.small.id, qty: 1 });

    expect(await stockOf(w.v1.id, w.big.id)).toBe(20);
    expect(await stockOf(w.v1.id, w.small.id)).toBe(0);
    expect(await db.movement.count()).toBe(before);
  });

  it('two moves racing into the last free space: exactly one wins', async () => {
    const w = await makeWarehouse();
    await putStock(w.v1.id, w.big.id, 20);
    await putStock(w.v2.id, w.small.id, 6); // 4 free

    const results = await Promise.all([
      moveStock(db, { variantId: w.v1.id, fromCellId: w.big.id, toCellId: w.small.id, qty: 3 }),
      moveStock(db, { variantId: w.v1.id, fromCellId: w.big.id, toCellId: w.small.id, qty: 3 }),
    ]);

    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await stockOf(w.v1.id, w.small.id)).toBe(3);
  });
});

describe('adjust', () => {
  it('needs a reason', async () => {
    const w = await makeWarehouse();
    expect(
      code(await adjustStock(db, { variantId: w.v1.id, cellId: w.big.id, delta: 1, note: '   ' })),
    ).toBe('NOTE_REQUIRED');
  });

  it('goes up within capacity and down to zero, never beyond', async () => {
    const w = await makeWarehouse();
    const adjust = (delta: number) =>
      adjustStock(db, { variantId: w.v1.id, cellId: w.small.id, delta, note: 'Stocktake' });

    expect(await adjust(11)).toEqual({
      ok: false,
      error: { code: 'OVER_CAPACITY', cell: 'A-01-03', free: 10 },
    });
    expect(await adjust(10)).toEqual({ ok: true });
    expect(await adjust(-11)).toEqual({
      ok: false,
      error: { code: 'INSUFFICIENT', available: 10 },
    });
    expect(await adjust(-10)).toEqual({ ok: true });
    expect(await stockOf(w.v1.id, w.small.id)).toBe(0);
  });
});
