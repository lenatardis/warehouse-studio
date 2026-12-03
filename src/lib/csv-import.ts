/**
 * Receipt lines from a CSV file (e.g. a supplier's packing list exported from
 * a spreadsheet). Runs in the browser. Columns, by header name:
 *
 *   sku, variant, cell, qty, unit_price
 *
 * `variant` is the variant's attributes as the app shows them
 * ("package 0805 · tolerance 1%") and may be empty when the product has only
 * one variant. Comma or semicolon separated (Excel in Ukraine uses ";"), and a
 * decimal comma is accepted in prices. All or nothing: any bad row means no
 * lines are imported, and every problem is reported with its row number.
 */

export const CSV_TEMPLATE =
  'sku,variant,cell,qty,unit_price\nRES-TF-10K,package 0805 · tolerance 1%,A-01-02,1000,0.0125\n';

export type CsvCatalog = {
  products: { sku: string; variants: { id: number; label: string }[] }[];
  cells: { id: number; code: string }[];
};

export type CsvLine = { variantId: string; cellId: string; qty: string; unitPrice: string };

export type CsvProblem =
  | { row: number; code: 'MISSING_COLUMNS'; columns: string[] }
  | { row: number; code: 'EMPTY' }
  | { row: number; code: 'UNKNOWN_SKU'; sku: string }
  | { row: number; code: 'VARIANT_REQUIRED'; sku: string }
  | { row: number; code: 'UNKNOWN_VARIANT'; sku: string; variant: string }
  | { row: number; code: 'UNKNOWN_CELL'; cell: string }
  | { row: number; code: 'BAD_QTY'; qty: string }
  | { row: number; code: 'BAD_PRICE'; price: string }
  | { row: number; code: 'TOO_MANY'; max: number };

export const MAX_ROWS = 200;
const COLUMNS = ['sku', 'variant', 'cell', 'qty', 'unit_price'] as const;

/** Split CSV text into rows of fields (quotes, doubled quotes, CRLF). */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] ?? '';
  const sep =
    (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === sep) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ''));
}

const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
/** "package 0805 · tolerance 1%" and "tolerance 1% · package 0805" are the same variant. */
const variantKey = (s: string) => s.split('·').map(norm).filter(Boolean).sort().join('|');

export function importReceiptLines(
  text: string,
  catalog: CsvCatalog,
): { ok: true; lines: CsvLine[] } | { ok: false; problems: CsvProblem[] } {
  const rows = parseCsv(text);
  const header = (rows[0] ?? []).map((h) => norm(h).replace(/\s+/g, '_'));
  const missing = COLUMNS.filter((c) => c !== 'variant' && !header.includes(c));
  if (rows.length === 0 || missing.length > 0)
    return { ok: false, problems: [{ row: 1, code: 'MISSING_COLUMNS', columns: [...missing] }] };
  if (rows.length < 2) return { ok: false, problems: [{ row: 2, code: 'EMPTY' }] };
  if (rows.length - 1 > MAX_ROWS)
    return { ok: false, problems: [{ row: MAX_ROWS + 2, code: 'TOO_MANY', max: MAX_ROWS }] };

  const col = (r: string[], name: (typeof COLUMNS)[number]) => {
    const i = header.indexOf(name);
    return i < 0 ? '' : (r[i] ?? '').trim();
  };
  const products = new Map(catalog.products.map((p) => [norm(p.sku), p]));
  const cells = new Map(catalog.cells.map((c) => [norm(c.code), c]));

  const problems: CsvProblem[] = [];
  const lines: CsvLine[] = [];
  rows.slice(1).forEach((r, i) => {
    const row = i + 2; // as a spreadsheet numbers it (row 1 = header)
    const sku = col(r, 'sku');
    const product = products.get(norm(sku));
    let variantId: number | undefined;
    if (!product) problems.push({ row, code: 'UNKNOWN_SKU', sku });
    else {
      const variant = col(r, 'variant');
      if (!variant) {
        if (product.variants.length === 1) variantId = product.variants[0]!.id;
        else problems.push({ row, code: 'VARIANT_REQUIRED', sku: product.sku });
      } else {
        variantId = product.variants.find((v) => variantKey(v.label) === variantKey(variant))?.id;
        if (variantId === undefined)
          problems.push({ row, code: 'UNKNOWN_VARIANT', sku: product.sku, variant });
      }
    }
    const cellCode = col(r, 'cell');
    const cell = cells.get(norm(cellCode));
    if (!cell) problems.push({ row, code: 'UNKNOWN_CELL', cell: cellCode });
    const qty = col(r, 'qty').replace(/[\s ]/g, '');
    if (!/^\d+$/.test(qty) || Number(qty) < 1 || Number(qty) > 1_000_000)
      problems.push({ row, code: 'BAD_QTY', qty: col(r, 'qty') });
    const price = col(r, 'unit_price').replace(/[\s ]/g, '').replace(',', '.');
    if (!/^\d+(\.\d{1,4})?$/.test(price))
      problems.push({ row, code: 'BAD_PRICE', price: col(r, 'unit_price') });
    if (variantId !== undefined && cell)
      lines.push({ variantId: String(variantId), cellId: String(cell.id), qty, unitPrice: price });
  });
  return problems.length > 0 ? { ok: false, problems } : { ok: true, lines };
}
