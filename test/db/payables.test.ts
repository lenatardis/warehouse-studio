import { describe, expect, it } from 'vitest';
import { addPayment, deletePayment, outstanding, paymentStatus } from '@/lib/payables';
import { cancelReceipt, postReceipt } from '@/lib/receipts';
import { db, makeDraft, makeWarehouse, withCleanDatabase } from './helpers';

withCleanDatabase();

async function postedReceipt(
  total = '100.00',
  warehouse?: Awaited<ReturnType<typeof makeWarehouse>>,
) {
  const w = warehouse ?? (await makeWarehouse());
  const draft = await makeDraft(
    w.supplier.id,
    [{ variantId: w.v1.id, cellId: w.big.id, qty: 10, unitPrice: (Number(total) / 10).toFixed(4) }],
    total,
  );
  expect(await postReceipt(db, draft.id)).toEqual({ ok: true });
  return draft;
}
const pay = (receiptId: number, amount: string) =>
  addPayment(db, { receiptId, date: new Date('2026-12-01'), amount, note: 'PP-1' });

describe('payments', () => {
  it('pay in parts until the receipt is paid, never more', async () => {
    const r = await postedReceipt('100.00');

    expect(await pay(r.id, '40.00')).toEqual({ ok: true });
    expect(await pay(r.id, '60.01')).toEqual({
      ok: false,
      error: { code: 'OVERPAID', owed: '60.00' },
    });
    expect(await pay(r.id, '60')).toEqual({ ok: true });
    expect(await pay(r.id, '0.01')).toEqual({
      ok: false,
      error: { code: 'OVERPAID', owed: '0.00' },
    });
    expect(await db.payment.count({ where: { receiptId: r.id } })).toBe(2);
  });

  it('refuses zero, negative, malformed amounts and unposted receipts', async () => {
    const w = await makeWarehouse();
    const draft = await makeDraft(w.supplier.id, [
      { variantId: w.v1.id, cellId: w.big.id, qty: 1, unitPrice: '5' },
    ]);
    const r = await postedReceipt('100.00', w);
    for (const amount of ['0', '-5', 'abc', '1.234'])
      expect(await pay(r.id, amount)).toEqual({ ok: false, error: { code: 'INVALID_AMOUNT' } });
    expect(await pay(draft.id, '1')).toEqual({
      ok: false,
      error: { code: 'NOT_POSTED', status: 'DRAFT' },
    });
    expect(await pay(9999, '1')).toEqual({ ok: false, error: { code: 'NOT_FOUND' } });
  });

  it('two payments racing for the last of the balance: exactly one is recorded', async () => {
    const r = await postedReceipt('100.00');
    const results = await Promise.all([pay(r.id, '70'), pay(r.id, '70')]);
    expect(results.filter((x) => x.ok)).toHaveLength(1);
    expect(results.find((x) => !x.ok)).toEqual({
      ok: false,
      error: { code: 'OVERPAID', owed: '30.00' },
    });
  });

  it('a receipt with payments cannot be cancelled until they are removed', async () => {
    const r = await postedReceipt();
    await pay(r.id, '10');
    expect(await cancelReceipt(db, r.id)).toEqual({ ok: false, error: { code: 'HAS_PAYMENTS' } });

    const payment = await db.payment.findFirstOrThrow({ where: { receiptId: r.id } });
    expect(await deletePayment(db, payment.id)).toEqual({ ok: true });
    expect(await deletePayment(db, payment.id)).toEqual({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
    expect(await cancelReceipt(db, r.id)).toEqual({ ok: true });
  });
});

describe('balances', () => {
  it('status follows the paid amount', () => {
    expect(paymentStatus('100.00', 0n)).toBe('UNPAID');
    expect(paymentStatus('100.00', 1n)).toBe('PARTLY_PAID');
    expect(paymentStatus('100.00', 10000n)).toBe('PAID');
  });

  it('outstanding: per currency, and in UAH at each receipt’s own rate', () => {
    const o = outstanding([
      { currency: 'USD', docTotal: '100.00', exchangeRate: '40', payments: [{ amount: '25' }] },
      { currency: 'USD', docTotal: '10.00', exchangeRate: '42', payments: [] },
      { currency: 'UAH', docTotal: '500.00', exchangeRate: '1', payments: [{ amount: '500' }] },
      { currency: 'EUR', docTotal: '1.00', exchangeRate: '45.5', payments: [] },
    ]);
    expect(Object.fromEntries(o.byCurrency)).toEqual({ USD: 8500n, EUR: 100n });
    expect(o.baseCents).toBe(3000_00n + 420_00n + 45_50n); // 75 USD × 40 + 10 USD × 42 + 1 EUR × 45.5
  });
});
