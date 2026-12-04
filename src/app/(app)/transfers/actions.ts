'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { prisma } from '@/lib/prisma';
import { forbidden, requireUser } from '@/lib/auth';
import { recordActivity } from '@/lib/activity';
import {
  createTransfer,
  deleteTransferDraft,
  receiveTransfer,
  shipTransfer,
  updateTransferDraft,
  type TransferError,
} from '@/lib/transfers';

export type TransferActionState = { ok: boolean; message: string; id?: number };

export type TransferInput = {
  fromWarehouseId: string;
  toWarehouseId: string;
  comment: string;
  lines: { lotId: string; fromCellId: string; qty: string }[];
};

const id = z.coerce.number().int().positive();
const Input = z.object({
  fromWarehouseId: id,
  toWarehouseId: id,
  comment: z.string().trim().max(500),
  lines: z.array(z.object({ lotId: id, fromCellId: id, qty: z.coerce.number() })).max(100),
});

type T = Awaited<ReturnType<typeof getTranslations<'Transfers.errors'>>>;
type F = Awaited<ReturnType<typeof getFormatter>>;

/** A refused step → a message for the person. */
function message(t: T, format: F, e: TransferError): string {
  const n = (x: number) => format.number(x);
  const day = (iso: string) =>
    format.dateTime(new Date(iso), { dateStyle: 'medium', timeZone: 'UTC' });
  const lines = (positions: number[]) => positions.join(', ');
  switch (e.code) {
    case 'NOT_FOUND':
      return t('notFound');
    case 'NOT_DRAFT':
      return t('notDraft');
    case 'NOT_SHIPPED':
      return t('notShipped');
    case 'SAME_WAREHOUSE':
      return t('sameWarehouse');
    case 'NO_LINES':
      return t('noLines');
    case 'INVALID_QTY':
      return t('invalidQty', { lines: lines(e.positions) });
    case 'WRONG_SOURCE':
      return t('wrongSource', { lines: lines(e.positions) });
    case 'INSUFFICIENT':
      return t('insufficient', {
        lines: e.lines
          .map((l) =>
            t('insufficientLine', {
              n: l.position,
              lot: l.lot,
              cell: l.cell,
              available: n(l.available),
            }),
          )
          .join('; '),
      });
    case 'EXPIRED':
      return t('expired', {
        lines: e.lines
          .map((l) => t('expiredLine', { n: l.position, lot: l.lot, date: day(l.expiresAt) }))
          .join('; '),
      });
    case 'CELL_REQUIRED':
      return t('cellRequired', { lines: lines(e.positions) });
    case 'WRONG_DESTINATION':
      return t('wrongDestination', { lines: lines(e.positions) });
    case 'STORAGE_MISMATCH':
      return t('storageMismatch', {
        lines: e.lines
          .map((l) => t('storageLine', { n: l.position, cell: l.cell, storage: l.storage }))
          .join('; '),
      });
    case 'OVER_CAPACITY':
      return t('overCapacity', {
        cells: e.cells
          .map((c) =>
            t('overCapacityCell', { code: c.code, free: n(c.free), incoming: n(c.incoming) }),
          )
          .join(', '),
      });
  }
}

function revalidate(transferId?: number) {
  revalidatePath('/transfers');
  if (transferId) revalidatePath(`/transfers/${transferId}`);
  revalidatePath('/cells', 'layout');
  revalidatePath('/movements');
  revalidatePath('/');
}

/** Create a draft (no id) or replace an existing draft. */
export async function saveTransfer(
  input: TransferInput,
  transferId?: number,
): Promise<TransferActionState> {
  const user = await requireUser();
  const denied = await forbidden(user, 'stock');
  if (denied) return { ok: false, message: denied };
  const [t, tt, format] = await Promise.all([
    getTranslations('Transfers.errors'),
    getTranslations('Transfers'),
    getFormatter(),
  ]);
  const parsed = Input.safeParse(input);
  if (!parsed.success) return { ok: false, message: t('incomplete') };
  const data = { ...parsed.data, userId: user.id, actor: user.actor };
  try {
    if (transferId === undefined) {
      const r = await createTransfer(prisma, data);
      if (!r.ok) return { ok: false, message: message(t, format, r.error) };
      await recordActivity(user, 'transferSaved', { number: r.number });
      revalidate();
      return { ok: true, message: tt('saved'), id: r.id };
    }
    const r = await updateTransferDraft(prisma, transferId, data);
    if (!r.ok) return { ok: false, message: message(t, format, r.error) };
  } catch (e) {
    console.error('saveTransfer failed', e);
    return { ok: false, message: t('failed') };
  }
  const saved = await prisma.transfer.findUnique({
    where: { id: transferId },
    select: { number: true },
  });
  await recordActivity(user, 'transferSaved', { number: saved?.number ?? '' });
  revalidate(transferId);
  return { ok: true, message: tt('saved'), id: transferId };
}

export async function shipTransferAction(transferId: number): Promise<TransferActionState> {
  const user = await requireUser();
  const denied = await forbidden(user, 'stock');
  if (denied) return { ok: false, message: denied };
  const [t, tt, format] = await Promise.all([
    getTranslations('Transfers.errors'),
    getTranslations('Transfers'),
    getFormatter(),
  ]);
  try {
    const r = await shipTransfer(prisma, transferId, user.id, user.actor);
    if (!r.ok) return { ok: false, message: message(t, format, r.error) };
  } catch (e) {
    console.error('shipTransfer failed', e);
    return { ok: false, message: t('failed') };
  }
  const tr = await prisma.transfer.findUnique({
    where: { id: transferId },
    select: { number: true, to: { select: { name: true } } },
  });
  await recordActivity(user, 'transferShipped', {
    number: tr?.number ?? '',
    to: tr?.to.name ?? '',
  });
  revalidate(transferId);
  return { ok: true, message: tt('shipped') };
}

/** `cells`: transfer line id → destination cell id. */
export async function receiveTransferAction(
  transferId: number,
  cells: Record<number, number>,
): Promise<TransferActionState> {
  const user = await requireUser();
  const denied = await forbidden(user, 'stock');
  if (denied) return { ok: false, message: denied };
  const [t, tt, format] = await Promise.all([
    getTranslations('Transfers.errors'),
    getTranslations('Transfers'),
    getFormatter(),
  ]);
  const clean = z.record(z.string(), id).safeParse(cells);
  if (!clean.success) return { ok: false, message: t('incomplete') };
  const byLine = Object.fromEntries(
    Object.entries(clean.data).map(([line, cell]) => [Number(line), cell]),
  );
  try {
    const r = await receiveTransfer(prisma, transferId, byLine, user.id, user.actor);
    if (!r.ok) return { ok: false, message: message(t, format, r.error) };
  } catch (e) {
    console.error('receiveTransfer failed', e);
    return { ok: false, message: t('failed') };
  }
  const tr = await prisma.transfer.findUnique({
    where: { id: transferId },
    select: { number: true },
  });
  await recordActivity(user, 'transferReceived', { number: tr?.number ?? '' });
  revalidate(transferId);
  return { ok: true, message: tt('received') };
}

export async function deleteTransferAction(transferId: number): Promise<TransferActionState> {
  const user = await requireUser();
  const denied = await forbidden(user, 'stock');
  if (denied) return { ok: false, message: denied };
  const [t, format] = await Promise.all([getTranslations('Transfers.errors'), getFormatter()]);
  const r = await deleteTransferDraft(prisma, transferId);
  if (!r.ok) return { ok: false, message: message(t, format, r.error) };
  revalidate();
  redirect('/transfers');
}
