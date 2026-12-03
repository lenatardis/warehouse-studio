/**
 * What the warehouse owes its suppliers. A posted receipt is a debt of its
 * document total, in the document's currency; payments reduce it. Payments
 * can't exceed what's owed, and only posted receipts can be paid.
 */
import type { PrismaClient } from '@/generated/prisma/client';
import { centsToString, toBaseCents, toCents, type DecimalLike } from './money';

export type PaymentStatus = 'UNPAID' | 'PARTLY_PAID' | 'PAID';

export function paymentStatus(docTotal: DecimalLike, paidCents: bigint): PaymentStatus {
  if (paidCents <= 0n) return 'UNPAID';
  return paidCents >= toCents(docTotal) ? 'PAID' : 'PARTLY_PAID';
}

export const sumPaidCents = (payments: { amount: DecimalLike }[]) =>
  payments.reduce((s, p) => s + toCents(p.amount), 0n);

/**
 * What's still owed on a set of posted receipts: per currency (document
 * money) and in total in UAH at each receipt's own rate.
 */
export function outstanding(
  receipts: {
    currency: string;
    docTotal: DecimalLike;
    exchangeRate: DecimalLike;
    payments: { amount: DecimalLike }[];
  }[],
) {
  const byCurrency = new Map<string, bigint>();
  let baseCents = 0n;
  for (const r of receipts) {
    const owed = toCents(r.docTotal) - sumPaidCents(r.payments);
    if (owed <= 0n) continue;
    byCurrency.set(r.currency, (byCurrency.get(r.currency) ?? 0n) + owed);
    baseCents += toBaseCents(owed, r.exchangeRate);
  }
  return { byCurrency, baseCents };
}

export type PaymentError =
  | { code: 'NOT_FOUND' }
  | { code: 'NOT_POSTED'; status: string }
  | { code: 'INVALID_AMOUNT' }
  | { code: 'OVERPAID'; owed: string };

/** Record a payment. The receipt row is locked, so two payments can't both use up the same balance. */
export async function addPayment(
  db: PrismaClient,
  input: {
    receiptId: number;
    date: Date;
    amount: string;
    note?: string | null;
    userId?: string | null;
    actor?: string | null;
  },
): Promise<{ ok: true } | { ok: false; error: PaymentError }> {
  let cents: bigint;
  try {
    cents = toCents(input.amount);
  } catch {
    return { ok: false, error: { code: 'INVALID_AMOUNT' } };
  }
  if (cents <= 0n) return { ok: false, error: { code: 'INVALID_AMOUNT' } };

  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ status: string; docTotal: string }[]>`
      SELECT status::text AS status, "docTotal"::text AS "docTotal"
      FROM "Receipt" WHERE id = ${input.receiptId} FOR UPDATE`;
    const receipt = rows[0];
    if (!receipt) return { ok: false, error: { code: 'NOT_FOUND' } };
    if (receipt.status !== 'POSTED')
      return { ok: false, error: { code: 'NOT_POSTED', status: receipt.status } };

    // Read after the lock: sees payments committed while we waited.
    const paid = sumPaidCents(
      await tx.payment.findMany({
        where: { receiptId: input.receiptId },
        select: { amount: true },
      }),
    );
    const owed = toCents(receipt.docTotal) - paid;
    if (cents > owed)
      return { ok: false, error: { code: 'OVERPAID', owed: centsToString(owed > 0n ? owed : 0n) } };

    await tx.payment.create({
      data: {
        receiptId: input.receiptId,
        date: input.date,
        amount: centsToString(cents),
        note: input.note?.trim() || null,
        createdById: input.userId ?? null,
        actor: input.actor ?? null,
      },
    });
    return { ok: true };
  });
}

/** Remove a payment entered by mistake (only while its receipt is posted). */
export async function deletePayment(
  db: PrismaClient,
  paymentId: number,
): Promise<{ ok: true } | { ok: false; error: { code: 'NOT_FOUND' } }> {
  return db.$transaction(async (tx) => {
    const payment = await tx.payment.findUnique({
      where: { id: paymentId },
      select: { receiptId: true },
    });
    if (!payment) return { ok: false, error: { code: 'NOT_FOUND' } };
    await tx.$queryRaw`SELECT id FROM "Receipt" WHERE id = ${payment.receiptId} FOR UPDATE`;
    const deleted = await tx.payment.deleteMany({ where: { id: paymentId } });
    return deleted.count === 1 ? { ok: true } : { ok: false, error: { code: 'NOT_FOUND' } };
  });
}
