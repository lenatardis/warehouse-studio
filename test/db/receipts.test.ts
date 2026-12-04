import { describe, expect, it } from 'vitest';
import { cancelReceipt, postReceipt, updateDraft } from '@/lib/receipts';
import { pickStock } from '@/lib/stock';
import { db, makeDraft, makeWarehouse, putStock, stockOf, withCleanDatabase } from './helpers';

withCleanDatabase();

describe('posting a receipt', () => {
  it('adds every line to stock with one RECEIPT movement each, recording who posted', async () => {
    const w = await makeWarehouse();
    await putStock(w.l1.id, w.big.id, 10);
    await db.user.create({ data: { id: 'u1', name: 'Keeper', email: 'k@example.com' } });
    const draft = await makeDraft(w.supplier.id, [
      { variantId: w.v1.id, cellId: w.big.id, qty: 30, unitPrice: '0.0125' },
      { variantId: w.v2.id, cellId: w.other.id, qty: 40, unitPrice: '0.5000' },
    ]);

    expect(await postReceipt(db, draft.id, 'u1')).toEqual({ ok: true });

    expect(await stockOf(w.l1.id, w.big.id)).toBe(40);
    expect(await stockOf(w.l2.id, w.other.id)).toBe(40);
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
    await putStock(w.l1.id, w.small.id, 4); // 6 free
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
    await putStock(w.l1.id, w.big.id, 10);
    const draft = await makeDraft(w.supplier.id, [
      { variantId: w.v1.id, cellId: w.big.id, qty: 25, unitPrice: '2' },
    ]);
    await postReceipt(db, draft.id);

    expect(await cancelReceipt(db, draft.id, null)).toEqual({ ok: true });

    expect(await stockOf(w.l1.id, w.big.id)).toBe(10);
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
    await pickStock(db, { lotId: w.l1.id, cellId: w.big.id, qty: 5 });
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

describe('editing a draft', () => {
  async function setup() {
    const w = await makeWarehouse();
    await db.user.create({ data: { id: 'author', name: 'Author', email: 'a@example.com' } });
    const draft = await makeDraft(w.supplier.id, [
      { variantId: w.v1.id, cellId: w.big.id, qty: 10, unitPrice: '1' },
    ]);
    await db.receipt.update({ where: { id: draft.id }, data: { createdById: 'author' } });
    const loaded = await db.receipt.findUniqueOrThrow({ where: { id: draft.id } });
    const edit = (version: Date, qty: number, comment: string) =>
      updateDraft(db, {
        id: draft.id,
        version,
        header: { comment, docTotal: qty.toFixed(2) },
        lines: [
          {
            position: 1,
            variantId: w.v1.id,
            cellId: w.big.id,
            qty,
            unitPrice: '1',
            lotNumber: 'L1',
            expiresAt: new Date('2099-12-31T00:00:00Z'),
          },
        ],
      });
    return { draft: loaded, edit };
  }

  it('saves when nobody else changed it, keeps the author, and returns the new version', async () => {
    const { draft, edit } = await setup();

    const r = await edit(draft.updatedAt, 12, 'checked');

    expect(r.ok).toBe(true);
    const saved = await db.receipt.findUniqueOrThrow({
      where: { id: draft.id },
      include: { lines: true },
    });
    expect(saved).toMatchObject({ comment: 'checked', createdById: 'author' });
    expect(saved.lines.map((l) => l.qty)).toEqual([12]);
    expect(r.ok && r.version.getTime()).toBe(saved.updatedAt.getTime());
    expect(r.ok && r.version.getTime()).not.toBe(draft.updatedAt.getTime());
  });

  it('refuses to overwrite a change the editor has not seen', async () => {
    const { draft, edit } = await setup();
    // Two people opened the same draft; the first one saves.
    expect((await edit(draft.updatedAt, 20, 'first')).ok).toBe(true);

    const second = await edit(draft.updatedAt, 30, 'second');

    expect(second).toEqual({ ok: false, error: { code: 'STALE' } });
    const kept = await db.receipt.findUniqueOrThrow({
      where: { id: draft.id },
      include: { lines: true },
    });
    expect(kept.comment).toBe('first');
    expect(kept.lines.map((l) => l.qty)).toEqual([20]);
  });

  it('two saves of the same version at once: exactly one wins', async () => {
    const { draft, edit } = await setup();

    const results = await Promise.all([
      edit(draft.updatedAt, 21, 'a'),
      edit(draft.updatedAt, 22, 'b'),
    ]);

    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toEqual({ ok: false, error: { code: 'STALE' } });
  });

  it('refuses to post a version the person has not seen; posts the one they have', async () => {
    const { draft, edit } = await setup();
    const changed = await edit(draft.updatedAt, 15, 'changed by someone else');
    if (!changed.ok) throw new Error('setup failed');

    expect(await postReceipt(db, draft.id, null, draft.updatedAt)).toEqual({
      ok: false,
      error: { code: 'STALE' },
    });
    expect(await db.movement.count()).toBe(0);
    expect(await postReceipt(db, draft.id, null, changed.version)).toEqual({ ok: true });
  });

  it('a posted receipt can no longer be edited', async () => {
    const { draft, edit } = await setup();
    await postReceipt(db, draft.id);
    expect(await edit(draft.updatedAt, 1, 'too late')).toMatchObject({
      ok: false,
      error: { code: 'NOT_DRAFT' },
    });
  });
});
