import { describe, expect, it } from 'vitest';
import { cancelReceipt, postReceipt } from '@/lib/receipts';
import { pickStock } from '@/lib/stock';
import { db, makeDraft, makeWarehouse, putStock, stockOf, withCleanDatabase } from './helpers';

withCleanDatabase();

describe('posting a receipt', () => {
  it('adds every line to stock with one RECEIPT movement each, recording who posted', async () => {
    const w = await makeWarehouse();
    await putStock(w.v1.id, w.big.id, 10);
    await db.user.create({ data: { id: 'u1', name: 'Keeper', email: 'k@example.com' } });
    const draft = await makeDraft(w.supplier.id, [
      { variantId: w.v1.id, cellId: w.big.id, qty: 30, unitPrice: '0.0125' },
      { variantId: w.v2.id, cellId: w.other.id, qty: 40, unitPrice: '0.5000' },
    ]);

    expect(await postReceipt(db, draft.id, 'u1')).toEqual({ ok: true });

    expect(await stockOf(w.v1.id, w.big.id)).toBe(40);
    expect(await stockOf(w.v2.id, w.other.id)).toBe(40);
    const moves = await db.movement.findMany({ where: { receiptId: draft.id } });
    expect(moves).toHaveLength(2);
    expect(moves.every((m) => m.reason === 'RECEIPT' && m.createdById === 'u1')).toBe(true);
    const posted = await db.receipt.findUniqueOrThrow({ where: { id: draft.id } });
    expect(posted.status).toBe('POSTED');
    expect(posted.postedAt).toBeInstanceOf(Date);
  });

  it('refuses a document whose total does not match its lines, to the cent', async () => {
    const w = await makeWarehouse();
    const draft = await makeDraft(
      w.supplier.id,
      [{ variantId: w.v1.id, cellId: w.big.id, qty: 3, unitPrice: '0.3333' }], // 1.00 after rounding
      '2.20',
    );

    const r = await postReceipt(db, draft.id);

    expect(r).toMatchObject({
      ok: false,
      error: { code: 'TOTAL_MISMATCH', linesTotal: '1.00', difference: '1.20' },
    });
    expect((await db.receipt.findUniqueOrThrow({ where: { id: draft.id } })).status).toBe('DRAFT');
    expect(await db.movement.count()).toBe(0);
  });

  it('refuses posting twice, and an empty document', async () => {
    const w = await makeWarehouse();
    const draft = await makeDraft(w.supplier.id, [
      { variantId: w.v1.id, cellId: w.big.id, qty: 1, unitPrice: '1' },
    ]);
    await postReceipt(db, draft.id);
    expect(await postReceipt(db, draft.id)).toMatchObject({
      ok: false,
      error: { code: 'NOT_DRAFT' },
    });

    const empty = await makeDraft(w.supplier.id, [], '0.00');
    expect(await postReceipt(db, empty.id)).toMatchObject({
      ok: false,
      error: { code: 'NO_LINES' },
    });
  });

  it('fills a cell exactly, but not one unit over (several lines into one cell count together)', async () => {
    const w = await makeWarehouse();
    await putStock(w.v1.id, w.small.id, 4); // 6 free
    const over = await makeDraft(w.supplier.id, [
      { variantId: w.v1.id, cellId: w.small.id, qty: 4, unitPrice: '1' },
      { variantId: w.v2.id, cellId: w.small.id, qty: 3, unitPrice: '1' },
    ]);
    const r = await postReceipt(db, over.id);
    expect(r).toMatchObject({
      ok: false,
      error: {
        code: 'OVER_CAPACITY',
        cells: [{ code: 'A-01-03', capacity: 10, current: 4, incoming: 7 }],
      },
    });
    expect(await db.movement.count({ where: { receiptId: over.id } })).toBe(0);

    const exact = await makeDraft(w.supplier.id, [
      { variantId: w.v2.id, cellId: w.small.id, qty: 6, unitPrice: '1' },
    ]);
    expect(await postReceipt(db, exact.id)).toEqual({ ok: true });
  });

  it('two receipts racing for the same cell: exactly one is posted', async () => {
    const w = await makeWarehouse();
    const a = await makeDraft(w.supplier.id, [
      { variantId: w.v1.id, cellId: w.small.id, qty: 6, unitPrice: '1' },
    ]);
    const b = await makeDraft(w.supplier.id, [
      { variantId: w.v2.id, cellId: w.small.id, qty: 6, unitPrice: '1' },
    ]);

    const results = await Promise.all([postReceipt(db, a.id), postReceipt(db, b.id)]);

    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toMatchObject({ error: { code: 'OVER_CAPACITY' } });
    const total = await db.unit.aggregate({ where: { cellId: w.small.id }, _sum: { qty: true } });
    expect(total._sum.qty).toBe(6);
  });
});

describe('cancelling a receipt', () => {
  it('writes reversal movements and takes the stock back out', async () => {
    const w = await makeWarehouse();
    await putStock(w.v1.id, w.big.id, 10);
    const draft = await makeDraft(w.supplier.id, [
      { variantId: w.v1.id, cellId: w.big.id, qty: 25, unitPrice: '2' },
    ]);
    await postReceipt(db, draft.id);

    expect(await cancelReceipt(db, draft.id, null)).toEqual({ ok: true });

    expect(await stockOf(w.v1.id, w.big.id)).toBe(10);
    expect(
      await db.movement.count({ where: { receiptId: draft.id, reason: 'RECEIPT_REVERSAL' } }),
    ).toBe(1);
    expect((await db.receipt.findUniqueOrThrow({ where: { id: draft.id } })).status).toBe(
      'CANCELLED',
    );
    expect(await cancelReceipt(db, draft.id)).toMatchObject({
      ok: false,
      error: { code: 'NOT_POSTED' },
    });
  });

  it('is refused once some of that stock has been picked, and changes nothing', async () => {
    const w = await makeWarehouse();
    const draft = await makeDraft(w.supplier.id, [
      { variantId: w.v1.id, cellId: w.big.id, qty: 25, unitPrice: '2' },
    ]);
    await postReceipt(db, draft.id);
    await pickStock(db, { variantId: w.v1.id, cellId: w.big.id, qty: 5 });
    const before = await db.movement.count();

    const r = await cancelReceipt(db, draft.id);

    expect(r).toEqual({
      ok: false,
      error: {
        code: 'ALREADY_PICKED',
        units: [{ variantId: w.v1.id, cellCode: 'A-01-01', needed: 25, available: 20 }],
      },
    });
    expect(await db.movement.count()).toBe(before);
    expect((await db.receipt.findUniqueOrThrow({ where: { id: draft.id } })).status).toBe('POSTED');
  });
});
