/**
 * End-to-end checks for posting and cancelling receipts, against the LOCAL
 * database (it creates and cancels test documents). Run: `pnpm check:receipts`,
 * then `pnpm db:seed` to get clean demo data back.
 *
 * Will become proper Vitest tests in Phase 4.
 */
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import {
  cancelReceipt,
  postReceipt,
  type CancelError,
  type PostError,
  type Result,
} from '../src/lib/receipts';

const url = process.env.DATABASE_URL ?? '';
const host = url ? new URL(url).hostname : '';
if (host !== 'localhost' && host !== '127.0.0.1') {
  console.error(
    `Refusing to run against "${host}": this script writes test data. Use the local database.`,
  );
  process.exit(1);
}

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
let failed = 0;
const check = (name: string, ok: boolean, detail?: unknown) => {
  if (!ok) failed++;
  console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : ' → ' + JSON.stringify(detail)}`);
};
const stockOf = async (variantId: number, cellId: number) =>
  (await db.unit.findUnique({ where: { variantId_cellId: { variantId, cellId } } }))?.qty ?? 0;
const cellFree = async (cellId: number) => {
  const c = await db.cell.findUniqueOrThrow({ where: { id: cellId }, include: { units: true } });
  return c.capacity - c.units.reduce((s, u) => s + u.qty, 0);
};
type Line = { variantId: number; cellId: number; qty: number; unitPrice: string };
const draft = (number: string, lines: Line[], docTotal: string) =>
  db.receipt.create({
    data: {
      number: `${number}-${Date.now()}`,
      date: new Date(),
      supplierId: 1,
      docTotal,
      lines: { create: lines.map((l, i) => ({ ...l, position: i + 1 })) },
    },
  });

async function main() {
  const typo = await db.receipt.findFirstOrThrow({ where: { status: 'DRAFT', currency: 'EUR' } });
  const ready = await db.receipt.findFirstOrThrow({
    where: { status: 'DRAFT', currency: 'USD' },
    include: { lines: true },
  });

  // 1. Totals mismatch
  let r: Result<PostError> | Result<CancelError> = await postReceipt(db, typo.id);
  check(
    'typo draft is refused with the exact difference',
    !r.ok && r.error.code === 'TOTAL_MISMATCH' && r.error.difference === '1.20',
    r,
  );
  check(
    '…and stays a draft with no movements',
    (await db.receipt.findUniqueOrThrow({ where: { id: typo.id } })).status === 'DRAFT' &&
      (await db.movement.count({ where: { receiptId: typo.id } })) === 0,
  );

  // 2. A good post
  const before = await Promise.all(ready.lines.map((l) => stockOf(l.variantId, l.cellId)));
  r = await postReceipt(db, ready.id);
  check('ready draft posts', r.ok, r);
  const after = await Promise.all(ready.lines.map((l) => stockOf(l.variantId, l.cellId)));
  check(
    'stock went up by each line qty',
    ready.lines.every((l, i) => after[i]! - before[i]! === l.qty),
    { before, after },
  );
  check(
    'one RECEIPT movement per line',
    (await db.movement.count({ where: { receiptId: ready.id, reason: 'RECEIPT' } })) ===
      ready.lines.length,
  );
  check(
    'status POSTED with postedAt',
    !!(await db.receipt.findUniqueOrThrow({ where: { id: ready.id } })).postedAt,
  );

  // 3. Posting twice
  r = await postReceipt(db, ready.id);
  check('posting again is refused (NOT_DRAFT)', !r.ok && r.error.code === 'NOT_DRAFT', r);

  // 4. Cancelling puts the stock back
  r = await cancelReceipt(db, ready.id);
  check('cancel succeeds', r.ok, r);
  const back = await Promise.all(ready.lines.map((l) => stockOf(l.variantId, l.cellId)));
  check(
    'stock is back to where it was',
    back.every((q, i) => q === before[i]),
    { before, back },
  );
  check(
    'RECEIPT_REVERSAL movements written',
    (await db.movement.count({ where: { receiptId: ready.id, reason: 'RECEIPT_REVERSAL' } })) > 0,
  );
  r = await cancelReceipt(db, ready.id);
  check('cancelling twice is refused (NOT_POSTED)', !r.ok && r.error.code === 'NOT_POSTED', r);

  // 5. Cancelling a receipt whose stock was already picked
  const picked = await db.receipt.findFirstOrThrow({
    where: {
      status: 'POSTED',
      lines: {
        some: { variant: { units: { some: { movements: { some: { reason: 'PICK' } } } } } },
      },
    },
    orderBy: { date: 'asc' },
  });
  const movesBefore = await db.movement.count();
  r = await cancelReceipt(db, picked.id);
  check(
    'cancel is refused when stock was already picked',
    !r.ok && r.error.code === 'ALREADY_PICKED',
    r,
  );
  check(
    '…and nothing changed',
    (await db.movement.count()) === movesBefore &&
      (await db.receipt.findUniqueOrThrow({ where: { id: picked.id } })).status === 'POSTED',
  );

  // 6. Capacity
  const unit = await db.unit.findFirstOrThrow({
    where: { qty: { gt: 0 }, cell: { code: { startsWith: 'B' } } },
  });
  const cellId = unit.cellId!;
  const free = await cellFree(cellId);
  const line = (qty: number): Line => ({
    variantId: unit.variantId,
    cellId,
    qty,
    unitPrice: '1.0000',
  });
  const over = await draft('TEST-OVER', [line(free + 1)], (free + 1).toFixed(2));
  r = await postReceipt(db, over.id);
  check(
    `over capacity by 1 is refused (free ${free})`,
    !r.ok && r.error.code === 'OVER_CAPACITY' && r.error.cells[0]!.incoming === free + 1,
    r,
  );
  const exact = await draft('TEST-EXACT', [line(free)], free.toFixed(2));
  r = await postReceipt(db, exact.id);
  check('exactly filling the cell is allowed', r.ok, r);
  await cancelReceipt(db, exact.id);

  // 7. Two posts race for the same cell: each fits alone, not both together
  const free2 = await cellFree(cellId);
  const half = Math.floor(free2 / 2) + 1;
  const a = await draft('TEST-RACE-A', [line(half)], half.toFixed(2));
  const b = await draft('TEST-RACE-B', [line(half)], half.toFixed(2));
  const results = await Promise.all([postReceipt(db, a.id), postReceipt(db, b.id)]);
  check(
    `concurrent posts (${half} + ${half} into ${free2} free): exactly one wins`,
    results.filter((x) => x.ok).length === 1 &&
      results.some((x) => !x.ok && x.error.code === 'OVER_CAPACITY'),
    results,
  );
  check('cell never exceeds capacity', (await cellFree(cellId)) >= 0);

  console.log(failed ? `\n${failed} check(s) FAILED` : '\nall checks passed');
  console.log('Run `pnpm db:seed` to reset the demo data.');
}

main()
  .catch((e: unknown) => {
    console.error(e);
    failed++;
  })
  .finally(async () => {
    await db.$disconnect();
    process.exitCode = failed ? 1 : 0;
  });
