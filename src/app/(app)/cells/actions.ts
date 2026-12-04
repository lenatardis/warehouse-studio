'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { getFormatter, getTranslations } from 'next-intl/server';
import { prisma } from '@/lib/prisma';
import { forbidden, requireUser } from '@/lib/auth';
import { recordActivity } from '@/lib/activity';
import { adjustStock, moveStock, pickStock, type StockResult } from '@/lib/stock';
import type { ActionState } from '@/app/(app)/products/actions';

const id = z.coerce.number().int().positive();
const qty = z.coerce.number().int().min(1).max(1_000_000);
const note = z.string().trim().max(200).optional();

const StockInput = z.discriminatedUnion('op', [
  z.object({ op: z.literal('pick'), lotId: id, cellId: id, qty, note }),
  z.object({ op: z.literal('move'), lotId: id, cellId: id, toCellId: id, qty, note }),
  z.object({
    op: z.literal('adjust'),
    lotId: id,
    cellId: id,
    qty,
    direction: z.enum(['add', 'remove']),
    note: z.string().trim().max(200),
  }),
]);
export type StockInput = z.input<typeof StockInput>;

export async function stockAction(input: StockInput): Promise<ActionState> {
  const user = await requireUser();
  const denied = await forbidden(user, 'stock');
  if (denied) return { ok: false, message: denied };
  const [t, ts, format] = await Promise.all([
    getTranslations('Stock.errors'),
    getTranslations('Stock'),
    getFormatter(),
  ]);
  const parsed = StockInput.safeParse(input);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    return { ok: false, message: field === 'qty' ? t('invalidQty') : t('failed') };
  }
  const op = parsed.data;
  const day = (iso: string) =>
    format.dateTime(new Date(iso), { dateStyle: 'medium', timeZone: 'UTC' });

  let result: StockResult;
  let success: string;
  try {
    if (op.op === 'pick') {
      result = await pickStock(prisma, { ...op, userId: user.id, actor: user.actor });
      success = ts('picked', { qty: format.number(op.qty) });
    } else if (op.op === 'move') {
      result = await moveStock(prisma, {
        ...op,
        fromCellId: op.cellId,
        userId: user.id,
        actor: user.actor,
      });
      const to = await prisma.cell.findUnique({
        where: { id: op.toCellId },
        select: { code: true },
      });
      success = ts('moved', { qty: format.number(op.qty), cell: to?.code ?? '' });
    } else {
      const delta = op.direction === 'add' ? op.qty : -op.qty;
      result = await adjustStock(prisma, { ...op, delta, userId: user.id, actor: user.actor });
      success = ts('adjusted', { delta: `${delta > 0 ? '+' : '−'}${format.number(op.qty)}` });
    }
  } catch (e) {
    console.error('stockAction failed', e);
    return { ok: false, message: t('failed') };
  }

  if (!result.ok) {
    const e = result.error;
    switch (e.code) {
      case 'INVALID_QTY':
        return { ok: false, message: t('invalidQty') };
      case 'SAME_CELL':
        return { ok: false, message: t('sameCell') };
      case 'NOTE_REQUIRED':
        return { ok: false, message: t('noteRequired') };
      case 'NOT_FOUND':
        return { ok: false, message: t('notFound') };
      case 'INSUFFICIENT':
        return { ok: false, message: t('insufficient', { available: format.number(e.available) }) };
      case 'OVER_CAPACITY':
        return {
          ok: false,
          message: t('overCapacity', { cell: e.cell, free: format.number(e.free) }),
        };
      case 'EXPIRED':
        return { ok: false, message: t('expired', { date: day(e.expiresAt) }) };
      case 'FEFO':
        return {
          ok: false,
          message: t('fefo', { lot: e.lot, cell: e.cell, date: day(e.expiresAt) }),
        };
      case 'STORAGE_MISMATCH':
        return { ok: false, message: t('storageMismatch', { cell: e.cell, storage: e.storage }) };
      case 'OTHER_WAREHOUSE':
        return { ok: false, message: t('otherWarehouse', { cell: e.cell }) };
    }
  }

  const [lot, cell] = await Promise.all([
    prisma.lot.findUnique({
      where: { id: op.lotId },
      select: { variant: { select: { product: { select: { sku: true } } } } },
    }),
    prisma.cell.findUnique({ where: { id: op.cellId }, select: { code: true } }),
  ]);
  const sku = lot?.variant.product.sku ?? '';
  const at = cell?.code ?? '';
  if (op.op === 'pick') await recordActivity(user, 'picked', { qty: op.qty, sku, cell: at });
  else if (op.op === 'move') {
    const to = await prisma.cell.findUnique({ where: { id: op.toCellId }, select: { code: true } });
    await recordActivity(user, 'moved', { qty: op.qty, sku, cell: at, to: to?.code ?? '' });
  } else
    await recordActivity(user, 'adjusted', {
      delta: `${op.direction === 'add' ? '+' : '−'}${op.qty}`,
      sku,
      cell: at,
    });

  revalidatePath('/cells', 'layout');
  revalidatePath('/movements');
  return { ok: true, message: success };
}
