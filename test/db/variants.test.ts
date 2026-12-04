import { describe, expect, it } from 'vitest';
import { postReceipt } from '@/lib/receipts';
import { pickStock } from '@/lib/stock';
import {
  deleteProduct,
  deleteVariant,
  saveVariant,
  type DeleteResult,
  type SaveVariantResult,
} from '@/lib/variants';
import { db, makeDraft, makeWarehouse, withCleanDatabase } from './helpers';

withCleanDatabase();
const code = (r: SaveVariantResult | DeleteResult) => (r.ok ? 'OK' : r.error.code);

describe('saving variants', () => {
  it('creates, refuses duplicates in any key order, refuses no-op edits, edits', async () => {
    const w = await makeWarehouse();
    const a = { strength: '1 g', form: 'tablets' };

    const created = await saveVariant(db, { productId: w.product.id, attributes: a });
    expect(created.ok).toBe(true);
    const variantId = created.ok ? created.variantId : 0;

    expect(
      code(
        await saveVariant(db, {
          productId: w.product.id,
          attributes: { form: 'tablets', strength: '1 g' },
        }),
      ),
    ).toBe('DUPLICATE');
    expect(code(await saveVariant(db, { productId: w.product.id, variantId, attributes: a }))).toBe(
      'UNCHANGED',
    );
    expect(
      code(
        await saveVariant(db, {
          productId: w.product.id,
          variantId,
          attributes: { strength: '500 mg' },
        }),
      ),
    ).toBe('DUPLICATE');
    expect(
      code(
        await saveVariant(db, {
          productId: w.product.id,
          variantId,
          attributes: { strength: '250 mg' },
        }),
      ),
    ).toBe('OK');
    expect(code(await saveVariant(db, { productId: 999, attributes: a }))).toBe('NOT_FOUND');
  });

  it('adding the same variant twice at once: exactly one wins', async () => {
    const w = await makeWarehouse();
    const results = await Promise.all([
      saveVariant(db, { productId: w.product.id, attributes: { strength: '1 g' } }),
      saveVariant(db, { productId: w.product.id, attributes: { strength: '1 g' } }),
    ]);
    expect(results.map(code).sort()).toEqual(['DUPLICATE', 'OK']);
  });
});

describe('deleting', () => {
  it('a variant is protected once it is on a receipt, in stock, or in the history', async () => {
    const w = await makeWarehouse();
    const draft = await makeDraft(w.supplier.id, [
      { variantId: w.v1.id, cellId: w.big.id, qty: 2, unitPrice: '1' },
    ]);

    expect(code(await deleteVariant(db, w.v1.id))).toBe('IN_RECEIPTS');
    await postReceipt(db, draft.id);
    expect(code(await deleteVariant(db, w.v1.id))).toBe('HAS_STOCK');
    await pickStock(db, { lotId: w.l1.id, cellId: w.big.id, qty: 2 });
    expect(code(await deleteVariant(db, w.v1.id))).toBe('HAS_HISTORY');
    expect(code(await deleteProduct(db, w.product.id))).toBe('HAS_HISTORY');
    expect(await db.movement.count({ where: { unit: { variantId: w.v1.id } } })).toBe(2);
  });

  it('a variant or product with no history is deleted', async () => {
    const w = await makeWarehouse();
    expect(code(await deleteVariant(db, w.v2.id))).toBe('OK');
    expect(code(await deleteProduct(db, w.product.id))).toBe('OK');
    expect(await db.variant.count()).toBe(0);
  });
});
