'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { prisma } from '@/lib/prisma';
import { forbidden, requireUser } from '@/lib/auth';
import { recordActivity } from '@/lib/activity';
import { Prisma } from '@/generated/prisma/client';
import { Currency } from '@/generated/prisma/enums';
import { isDecimal } from '@/lib/money';
import { normalizeLotNumber, parseDate } from '@/lib/lots';
import { cancelReceipt, postReceipt, updateDraft } from '@/lib/receipts';
import { fetchNbuRate } from '@/lib/nbu';
import { addPayment, deletePayment } from '@/lib/payables';

/** `version`: the draft's new version after a save (see `updateDraft`). */
export type ReceiptActionState = { ok: boolean; message: string; id?: number; version?: string };

export type ReceiptInput = {
  id?: number;
  supplierId: string;
  /** The warehouse receiving the goods. */
  warehouseId: string;
  number: string;
  date: string;
  currency: Currency;
  exchangeRate: string;
  docTotal: string;
  comment: string;
  lines: {
    variantId: string;
    cellId: string;
    qty: string;
    unitPrice: string;
    lotNumber: string;
    /** `YYYY-MM-DD` */
    expiresAt: string;
  }[];
};

type T = Awaited<ReturnType<typeof getTranslations<'Receipt.errors'>>>;

function receiptSchema(t: T) {
  const line = z.object({
    variantId: z.string(),
    cellId: z.string(),
    qty: z.string(),
    unitPrice: z.string(),
    lotNumber: z.string(),
    expiresAt: z.string(),
  });
  return z
    .object({
      id: z.number().int().positive().optional(),
      supplierId: z.coerce
        .number({ error: t('supplierRequired') })
        .int()
        .positive(t('supplierRequired')),
      warehouseId: z.coerce.number().int().positive(t('warehouseRequired')),
      number: z.string().trim().min(1, t('numberRequired')).max(50),
      date: z.iso.date(t('dateInvalid')),
      currency: z.enum(Currency),
      exchangeRate: z.string().trim(),
      docTotal: z
        .string()
        .trim()
        .refine((v) => isDecimal(v, 2), t('totalInvalid')),
      comment: z
        .string()
        .trim()
        .max(500)
        .transform((v) => v || null),
      lines: z.array(line).max(200, t('tooManyLines')),
    })
    .superRefine((r, ctx) => {
      const rateOk =
        r.currency === 'UAH' || (isDecimal(r.exchangeRate, 6) && Number(r.exchangeRate) > 0);
      if (!rateOk)
        ctx.addIssue({ code: 'custom', path: ['exchangeRate'], message: t('rateInvalid') });
      r.lines.forEach((l, i) => {
        const n = i + 1;
        const issue = (message: string) =>
          ctx.addIssue({ code: 'custom', path: ['lines', i], message });
        if (!/^\d+$/.test(l.variantId) || !/^\d+$/.test(l.cellId))
          issue(t('lineIncomplete', { n }));
        else if (!/^\d+$/.test(l.qty.trim()) || Number(l.qty) < 1 || Number(l.qty) > 1_000_000)
          issue(t('qtyInvalid', { n }));
        else if (!isDecimal(l.unitPrice, 4)) issue(t('priceInvalid', { n }));
        else if (!normalizeLotNumber(l.lotNumber)) issue(t('lotInvalid', { n }));
        else if (!parseDate(l.expiresAt.trim())) issue(t('expiryInvalid', { n }));
      });
    });
}

const isPrismaError = (e: unknown, code: string) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === code;

/** Version string as the editor holds it → Date (undefined if missing or malformed). */
const toVersion = (v?: string) => {
  const d = v ? new Date(v) : undefined;
  return d && !Number.isNaN(d.getTime()) ? d : undefined;
};

/**
 * Create a draft, or replace the header and lines of an existing draft.
 * `version`: the draft's `updatedAt` as the editor loaded it (required for an
 * existing draft), so two people can't silently overwrite each other.
 */
export async function saveReceipt(
  input: ReceiptInput,
  version?: string,
): Promise<ReceiptActionState> {
  const user = await requireUser();
  const denied = await forbidden(user, 'receipts');
  if (denied) return { ok: false, message: denied };
  const [t, tr] = await Promise.all([
    getTranslations('Receipt.errors'),
    getTranslations('Receipt'),
  ]);
  const parsed = receiptSchema(t).safeParse(input);
  if (!parsed.success)
    return { ok: false, message: parsed.error.issues[0]?.message ?? t('failed') };

  const { id, lines, ...header } = parsed.data;
  const data = {
    ...header,
    date: new Date(`${header.date}T00:00:00Z`),
    exchangeRate: header.currency === 'UAH' ? '1' : header.exchangeRate,
  };
  const lineRows = lines.map((l, i) => ({
    position: i + 1,
    variantId: Number(l.variantId),
    cellId: Number(l.cellId),
    qty: Number(l.qty),
    unitPrice: l.unitPrice.trim(),
    lotNumber: normalizeLotNumber(l.lotNumber)!,
    expiresAt: parseDate(l.expiresAt.trim())!,
  }));

  try {
    if (id === undefined) {
      const created = await prisma.receipt.create({
        data: { ...data, createdById: user.id, actor: user.actor, lines: { create: lineRows } },
        select: { id: true, updatedAt: true },
      });
      await recordActivity(user, 'receiptSaved', { number: data.number });
      revalidatePath('/receipts');
      return {
        ok: true,
        message: tr('saved'),
        id: created.id,
        version: created.updatedAt.toISOString(),
      };
    }

    const seen = toVersion(version);
    if (!seen) return { ok: false, message: t('stale') };
    const result = await updateDraft(prisma, { id, version: seen, header: data, lines: lineRows });
    if (!result.ok) {
      const code = result.error.code;
      return {
        ok: false,
        message: t(code === 'STALE' ? 'stale' : code === 'NOT_FOUND' ? 'notFound' : 'notDraft'),
      };
    }
    await recordActivity(user, 'receiptSaved', { number: data.number });
    revalidatePath('/receipts');
    revalidatePath(`/receipts/${id}`);
    return { ok: true, message: tr('saved'), id, version: result.version.toISOString() };
  } catch (e) {
    if (isPrismaError(e, 'P2002')) return { ok: false, message: t('numberTaken') };
    console.error('saveReceipt failed', e);
    return { ok: false, message: t('failed') };
  }
}

export async function postReceiptAction(id: number, version?: string): Promise<ReceiptActionState> {
  const user = await requireUser();
  const denied = await forbidden(user, 'receipts');
  if (denied) return { ok: false, message: denied };
  const [t, tr, format] = await Promise.all([
    getTranslations('Receipt.errors'),
    getTranslations('Receipt'),
    getFormatter(),
  ]);
  const receipt = await prisma.receipt.findUnique({
    where: { id },
    select: { currency: true, number: true },
  });
  if (!receipt) return { ok: false, message: t('notFound') };
  const money = (amount: string) =>
    format.number(Number(amount), { style: 'currency', currency: receipt.currency });

  let result;
  try {
    result = await postReceipt(prisma, id, user.id, toVersion(version), user.actor);
  } catch (e) {
    console.error('postReceipt failed', e);
    return { ok: false, message: t('failed') };
  }
  if (!result.ok) {
    const e = result.error;
    switch (e.code) {
      case 'NOT_FOUND':
        return { ok: false, message: t('notFound') };
      case 'NOT_DRAFT':
        return { ok: false, message: t('notDraft') };
      case 'STALE':
        return { ok: false, message: t('stale') };
      case 'NO_LINES':
        return { ok: false, message: t('noLines') };
      case 'TOTAL_MISMATCH':
        return {
          ok: false,
          message: t('totalMismatch', {
            doc: money(e.docTotal),
            lines: money(e.linesTotal),
            diff: money(e.difference),
          }),
        };
      case 'OVER_CAPACITY':
        return {
          ok: false,
          message: t('overCapacity', {
            cells: e.cells
              .map((c) =>
                t('overCapacityCell', {
                  code: c.code,
                  free: format.number(Math.max(0, c.capacity - c.current)),
                  incoming: format.number(c.incoming),
                }),
              )
              .join(', '),
          }),
        };
      case 'EXPIRED':
        return { ok: false, message: t('expiredLines', { lines: e.positions.join(', ') }) };
      case 'WRONG_WAREHOUSE':
        return { ok: false, message: t('wrongWarehouse', { lines: e.positions.join(', ') }) };
      case 'STORAGE_MISMATCH':
        return {
          ok: false,
          message: t('storageLines', {
            lines: e.lines
              .map((l) => t('storageLine', { n: l.position, cell: l.cell, storage: l.storage }))
              .join('; '),
          }),
        };
      case 'LOT_EXPIRY_MISMATCH':
        return {
          ok: false,
          message: t('lotExpiryMismatch', {
            lines: e.lines
              .map((l) =>
                t('lotExpiryLine', {
                  n: l.position,
                  lot: l.lot,
                  date: format.dateTime(new Date(l.expiresAt), {
                    dateStyle: 'medium',
                    timeZone: 'UTC',
                  }),
                }),
              )
              .join('; '),
          }),
        };
    }
  }

  revalidatePath('/receipts');
  revalidatePath(`/receipts/${id}`);
  revalidatePath('/cells', 'layout');
  await recordActivity(user, 'receiptPosted', { number: receipt.number });
  return { ok: true, message: tr('posted') };
}

export async function cancelReceiptAction(id: number): Promise<ReceiptActionState> {
  const user = await requireUser();
  const denied = await forbidden(user, 'cancelReceipt');
  if (denied) return { ok: false, message: denied };
  const [t, tr, format] = await Promise.all([
    getTranslations('Receipt.errors'),
    getTranslations('Receipt'),
    getFormatter(),
  ]);
  let result;
  try {
    result = await cancelReceipt(prisma, id, user.id, user.actor);
  } catch (e) {
    console.error('cancelReceipt failed', e);
    return { ok: false, message: t('failed') };
  }
  if (!result.ok) {
    const e = result.error;
    switch (e.code) {
      case 'NOT_FOUND':
        return { ok: false, message: t('notFound') };
      case 'NOT_POSTED':
        return { ok: false, message: t('notPosted') };
      case 'HAS_PAYMENTS':
        return { ok: false, message: t('hasPayments') };
      case 'ALREADY_PICKED':
        return {
          ok: false,
          message: t('alreadyPicked', {
            units: e.units
              .map((u) =>
                t('alreadyPickedUnit', {
                  cell: u.cellCode,
                  needed: format.number(u.needed),
                  available: format.number(u.available),
                }),
              )
              .join(', '),
          }),
        };
    }
  }

  revalidatePath('/receipts');
  revalidatePath(`/receipts/${id}`);
  revalidatePath('/cells', 'layout');
  const cancelled = await prisma.receipt.findUnique({ where: { id }, select: { number: true } });
  await recordActivity(user, 'receiptCancelled', { number: cancelled?.number ?? '' });
  return { ok: true, message: tr('cancelled') };
}

/** Delete a draft (it never touched stock). Posted documents are kept forever. */
export async function deleteDraftAction(id: number): Promise<ReceiptActionState> {
  const user = await requireUser();
  const denied = await forbidden(user, 'receipts');
  if (denied) return { ok: false, message: denied };
  const t = await getTranslations('Receipt.errors');
  const draft = await prisma.receipt.findUnique({ where: { id }, select: { number: true } });
  const { count } = await prisma.receipt.deleteMany({ where: { id, status: 'DRAFT' } });
  if (count === 1) await recordActivity(user, 'draftDeleted', { number: draft?.number ?? '' });
  if (count === 0) return { ok: false, message: t('notDraft') };
  revalidatePath('/receipts');
  redirect('/receipts');
}

/** The NBU's official rate for the receipt's currency and date. */
export async function nbuRateAction(
  currency: Currency,
  date: string,
): Promise<{ ok: true; rate: string } | { ok: false; message: string }> {
  const user = await requireUser();
  const denied = await forbidden(user, 'receipts');
  if (denied) return { ok: false, message: denied };
  const t = await getTranslations('Receipt.errors');
  if (currency === 'UAH' || !/^\d{4}-\d{2}-\d{2}$/.test(date))
    return { ok: false, message: t('dateInvalid') };
  const result = await fetchNbuRate(currency, date);
  if (result.ok) return { ok: true, rate: result.rate };
  return { ok: false, message: t(result.error === 'NO_RATE' ? 'nbuNoRate' : 'nbuUnavailable') };
}

/** Record a payment to the supplier against a posted receipt. */
export async function addPaymentAction(
  receiptId: number,
  input: { date: string; amount: string; note: string },
): Promise<ReceiptActionState> {
  const user = await requireUser();
  const denied = await forbidden(user, 'payments');
  if (denied) return { ok: false, message: denied };
  const [t, format] = await Promise.all([getTranslations('Payments'), getFormatter()]);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || Number.isNaN(Date.parse(input.date)))
    return { ok: false, message: t('errors.date') };
  const amount = input.amount.trim().replace(',', '.');
  let result;
  try {
    result = await addPayment(prisma, {
      receiptId,
      date: new Date(`${input.date}T00:00:00Z`),
      amount,
      note: input.note.slice(0, 200),
      userId: user.id,
      actor: user.actor,
    });
  } catch (e) {
    console.error('addPayment failed', e);
    return { ok: false, message: t('errors.failed') };
  }
  if (!result.ok) {
    const e = result.error;
    if (e.code === 'OVERPAID') {
      const receipt = await prisma.receipt.findUnique({
        where: { id: receiptId },
        select: { currency: true },
      });
      return {
        ok: false,
        message: t('errors.overpaid', {
          owed: format.number(Number(e.owed), {
            style: 'currency',
            currency: receipt?.currency ?? 'UAH',
          }),
        }),
      };
    }
    return {
      ok: false,
      message: t(
        e.code === 'INVALID_AMOUNT'
          ? 'errors.amount'
          : e.code === 'NOT_POSTED'
            ? 'errors.notPosted'
            : 'errors.notFound',
      ),
    };
  }
  revalidatePath('/receipts');
  revalidatePath(`/receipts/${receiptId}`);
  revalidatePath('/suppliers', 'layout');
  revalidatePath('/');
  const paid = await prisma.receipt.findUnique({
    where: { id: receiptId },
    select: { number: true, currency: true },
  });
  await recordActivity(user, 'paymentAdded', {
    number: paid?.number ?? '',
    amount: `${amount} ${paid?.currency ?? ''}`,
  });
  return { ok: true, message: t('added') };
}

export async function deletePaymentAction(
  receiptId: number,
  paymentId: number,
): Promise<ReceiptActionState> {
  const user = await requireUser();
  const denied = await forbidden(user, 'payments');
  if (denied) return { ok: false, message: denied };
  const t = await getTranslations('Payments');
  const result = await deletePayment(prisma, paymentId);
  if (!result.ok) return { ok: false, message: t('errors.notFound') };
  revalidatePath('/receipts');
  revalidatePath(`/receipts/${receiptId}`);
  revalidatePath('/suppliers', 'layout');
  revalidatePath('/');
  const unpaid = await prisma.receipt.findUnique({
    where: { id: receiptId },
    select: { number: true },
  });
  await recordActivity(user, 'paymentDeleted', { number: unpaid?.number ?? '' });
  return { ok: true, message: t('deleted') };
}
