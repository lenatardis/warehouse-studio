/**
 * End-to-end checks of the business rules (receipts and stock operations),
 * against the LOCAL database: it writes test data. Run `pnpm check:domain`,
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
import { adjustStock, moveStock, pickStock, type StockResult } from '../src/lib/stock';
import {
  deleteProduct,
  deleteVariant,
  normalizeAttributes,
  saveVariant,
  type DeleteResult,
  type SaveVariantResult,
} from '../src/lib/variants';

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

  await stockChecks();
  await variantChecks();

  // Whatever happened above, the ledger must still explain every quantity.
  const drift = await db.$queryRaw<{ n: bigint }[]>`
    SELECT COUNT(*) AS n FROM "Unit" u
    WHERE u.qty <> (SELECT COALESCE(SUM(delta), 0) FROM "Movement" m WHERE m."unitId" = u.id)`;
  check('every stock quantity equals the sum of its movements', drift[0]!.n === 0n, drift);

  console.log(failed ? `\n${failed} check(s) FAILED` : '\nall checks passed');
  console.log('Run `pnpm db:seed` to reset the demo data.');
}

async function stockChecks() {
  console.log('\n— stock operations');
  const unit = await db.unit.findFirstOrThrow({
    where: { qty: { gte: 20 }, cell: { code: { startsWith: 'A' } } },
    include: { cell: true },
  });
  const v = unit.variantId;
  const from = unit.cellId!;
  const err = (r: StockResult) => (r.ok ? 'OK' : r.error.code);
  const movesBefore = await db.movement.count();

  // Pick
  let r = await pickStock(db, { variantId: v, cellId: from, qty: unit.qty + 1 });
  check(
    'pick more than available is refused',
    !r.ok && r.error.code === 'INSUFFICIENT' && r.error.available === unit.qty,
    r,
  );
  check(
    '…and nothing changed',
    (await db.movement.count()) === movesBefore && (await stockOf(v, from)) === unit.qty,
  );
  r = await pickStock(db, { variantId: v, cellId: from, qty: 0 });
  check('pick of 0 is refused', err(r) === 'INVALID_QTY', r);
  r = await pickStock(db, { variantId: v, cellId: from, qty: 5, note: 'SO-TEST-1' });
  const pick = await db.movement.findFirst({ where: { unitId: unit.id }, orderBy: { id: 'desc' } });
  check(
    'pick 5 takes 5 out, with a PICK movement and its note',
    r.ok &&
      (await stockOf(v, from)) === unit.qty - 5 &&
      pick?.reason === 'PICK' &&
      pick.delta === -5 &&
      pick.note === 'SO-TEST-1',
    { r, pick },
  );

  // Move
  r = await moveStock(db, { variantId: v, fromCellId: from, toCellId: from, qty: 1 });
  check('move into the same cell is refused', err(r) === 'SAME_CELL', r);
  const target = await db.cell.findFirstOrThrow({
    where: { code: { startsWith: 'A' }, id: { not: from } },
    orderBy: { code: 'desc' },
  });
  const targetFree = await cellFree(target.id);
  if (targetFree < 5) {
    r = await moveStock(db, { variantId: v, fromCellId: from, toCellId: target.id, qty: 5 });
    check('move into a cell without room is refused', err(r) === 'OVER_CAPACITY', r);
  }
  const roomy = await db.cell.findFirstOrThrow({ where: { code: 'A-03-03' } }); // empty in the seed
  const src = await stockOf(v, from);
  r = await moveStock(db, {
    variantId: v,
    fromCellId: from,
    toCellId: roomy.id,
    qty: 4,
    note: 'Re-slotting',
  });
  const pair = await db.movement.findMany({
    where: { reason: 'MOVE' },
    orderBy: { id: 'desc' },
    take: 2,
  });
  check(
    'move 4: source −4, target +4',
    r.ok && (await stockOf(v, from)) === src - 4 && (await stockOf(v, roomy.id)) === 4,
    r,
  );
  check(
    '…as two MOVE movements sharing one batchId and summing to 0',
    pair.length === 2 &&
      !!pair[0]!.batchId &&
      pair[0]!.batchId === pair[1]!.batchId &&
      pair[0]!.delta + pair[1]!.delta === 0,
    pair,
  );
  const roomyFree = await cellFree(roomy.id);
  r = await moveStock(db, { variantId: v, fromCellId: from, toCellId: roomy.id, qty: src - 4 + 1 });
  check('move more than the source holds is refused', err(r) === 'INSUFFICIENT', r);

  // Adjust
  r = await adjustStock(db, { variantId: v, cellId: roomy.id, delta: 1, note: '   ' });
  check('adjust without a reason is refused', err(r) === 'NOTE_REQUIRED', r);
  r = await adjustStock(db, { variantId: v, cellId: roomy.id, delta: -5, note: 'Stocktake' });
  check(
    'adjust below zero is refused',
    !r.ok && r.error.code === 'INSUFFICIENT' && r.error.available === 4,
    r,
  );
  r = await adjustStock(db, {
    variantId: v,
    cellId: roomy.id,
    delta: roomyFree + 1,
    note: 'Found',
  });
  check('adjust up beyond capacity is refused', err(r) === 'OVER_CAPACITY', r);
  r = await adjustStock(db, {
    variantId: v,
    cellId: roomy.id,
    delta: -1,
    note: 'Damaged in handling',
  });
  check('adjust −1 works', r.ok && (await stockOf(v, roomy.id)) === 3, r);
  r = await adjustStock(db, {
    variantId: v,
    cellId: roomy.id,
    delta: 2,
    note: 'Found during stocktake',
  });
  check('adjust +2 works', r.ok && (await stockOf(v, roomy.id)) === 5, r);

  // Two picks race for the same stock: each fits alone, not both together
  const left = await stockOf(v, roomy.id); // 5
  const results = await Promise.all([
    pickStock(db, { variantId: v, cellId: roomy.id, qty: 3 }),
    pickStock(db, { variantId: v, cellId: roomy.id, qty: 3 }),
  ]);
  check(
    `concurrent picks (3 + 3 of ${left}): exactly one wins`,
    results.filter((x) => x.ok).length === 1 && (await stockOf(v, roomy.id)) === left - 3,
    results,
  );
}

async function variantChecks() {
  console.log('\n— variants');
  const code = (r: SaveVariantResult | DeleteResult) => (r.ok ? 'OK' : r.error.code);

  // Attribute input
  const n = normalizeAttributes([
    { key: ' Max  Current ', value: ' 2 A ' },
    { key: '', value: '' },
  ]);
  check(
    'attribute names are normalised, blank rows ignored',
    n.ok && JSON.stringify(n.attributes) === '{"max_current":"2 A"}',
    n,
  );
  const dup = normalizeAttributes([
    { key: 'Package', value: '0805' },
    { key: 'package', value: '1206' },
  ]);
  check('the same attribute twice is refused', !dup.ok && dup.error.code === 'DUPLICATE_KEY', dup);
  const noValue = normalizeAttributes([{ key: 'package', value: ' ' }]);
  check(
    'an attribute without a value is refused',
    !noValue.ok && noValue.error.code === 'VALUE_REQUIRED',
    noValue,
  );
  const none = normalizeAttributes([{ key: '', value: '' }]);
  check('a variant needs at least one attribute', !none.ok && none.error.code === 'EMPTY', none);

  // Create / edit
  const product = await db.product.create({
    data: { sku: `TEST-VAR-${Date.now()}`, name: 'Variant checks' },
  });
  const a = { package: '0805', tolerance: '1%' };
  let s = await saveVariant(db, { productId: product.id, attributes: a });
  check('a variant is created', s.ok, s);
  const variantId = s.ok ? s.variantId : 0;
  s = await saveVariant(db, {
    productId: product.id,
    attributes: { tolerance: '1%', package: '0805' },
  });
  check('the same attributes in another order are a duplicate', code(s) === 'DUPLICATE', s);
  s = await saveVariant(db, { productId: product.id, variantId, attributes: a });
  check('saving without changes is refused', code(s) === 'UNCHANGED', s);
  const results = await Promise.all([
    saveVariant(db, { productId: product.id, attributes: { package: '1206' } }),
    saveVariant(db, { productId: product.id, attributes: { package: '1206' } }),
  ]);
  check(
    'adding the same variant twice at once: exactly one wins',
    results.filter((x) => x.ok).length === 1 && results.some((x) => code(x) === 'DUPLICATE'),
    results,
  );
  s = await saveVariant(db, { productId: product.id, variantId, attributes: { package: '0603' } });
  check('a variant is edited', s.ok, s);

  // Delete: refused once it has anything to do with stock
  const cells = await db.cell.findMany({ include: { units: true }, orderBy: { id: 'asc' } });
  const cell = cells.find((c) => c.capacity - c.units.reduce((t, u) => t + u.qty, 0) >= 2)!;
  const receipt = await draft(
    'VAR',
    [{ variantId, cellId: cell.id, qty: 2, unitPrice: '1.0000' }],
    '2.00',
  );
  let d = await deleteVariant(db, variantId);
  check('a variant on a draft receipt cannot be deleted', code(d) === 'IN_RECEIPTS', d);
  const posted = await postReceipt(db, receipt.id);
  check('(setup) the receipt posts', posted.ok, posted);
  d = await deleteVariant(db, variantId);
  check('a variant in stock cannot be deleted', code(d) === 'HAS_STOCK', d);
  const picked = await pickStock(db, { variantId, cellId: cell.id, qty: 2 });
  check('(setup) all of it is picked', picked.ok, picked);
  d = await deleteVariant(db, variantId);
  check('a variant with movements cannot be deleted', code(d) === 'HAS_HISTORY', d);
  d = await deleteProduct(db, product.id);
  check('a product whose variant has history cannot be deleted', !d.ok, d);
  check(
    'its movements are all still there',
    (await db.movement.count({ where: { unit: { variantId } } })) === 2,
  );

  // Delete: allowed while nothing has happened
  const spare = results.find((x) => x.ok);
  d = spare?.ok
    ? await deleteVariant(db, spare.variantId)
    : { ok: false, error: { code: 'NOT_FOUND' } };
  check('a fresh variant is deleted', d.ok, d);
  const clean = await db.product.create({
    data: {
      sku: `TEST-DEL-${Date.now()}`,
      name: 'Delete me',
      variants: { create: [{ attributes: a }] },
    },
  });
  d = await deleteProduct(db, clean.id);
  check(
    'a product without history is deleted with its variants',
    d.ok && (await db.variant.count({ where: { productId: clean.id } })) === 0,
    d,
  );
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
