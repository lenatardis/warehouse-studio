import { describe, expect, it } from 'vitest';
import { CSV_TEMPLATE, importReceiptLines, parseCsv } from '@/lib/csv-import';

const catalog = {
  products: [
    {
      sku: 'RES-TF-10K',
      variants: [
        { id: 1, label: 'package 0805 · tolerance 1%' },
        { id: 2, label: 'package 1206 · tolerance 1%' },
      ],
    },
    { sku: 'PSU-DIN-12V', variants: [{ id: 3, label: 'power 60 W' }] },
  ],
  cells: [
    { id: 10, code: 'A-01-02' },
    { id: 11, code: 'B-02-03' },
  ],
};

describe('parseCsv', () => {
  it('handles quotes, doubled quotes, CRLF, a BOM and blank lines', () => {
    expect(parseCsv('﻿a,"b, c","say ""hi"""\r\n\r\n1,2,3\n')).toEqual([
      ['a', 'b, c', 'say "hi"'],
      ['1', '2', '3'],
    ]);
  });

  it('detects semicolon-separated files', () => {
    expect(parseCsv('sku;qty\nX;1,5')).toEqual([
      ['sku', 'qty'],
      ['X', '1,5'],
    ]);
  });
});

describe('importReceiptLines', () => {
  it('imports the template', () => {
    expect(importReceiptLines(CSV_TEMPLATE, catalog)).toEqual({
      ok: true,
      lines: [{ variantId: '1', cellId: '10', qty: '1000', unitPrice: '0.0125' }],
    });
  });

  it('matches loosely: case, spacing, attribute order, decimal comma, one-variant products', () => {
    const csv =
      'SKU;Variant;Cell;Qty;Unit price\n' +
      'res-tf-10k;Tolerance 1% · package 1206;a-01-02;1 000;0,5\n' +
      'PSU-DIN-12V;;B-02-03;4;12,9\n';
    expect(importReceiptLines(csv, catalog)).toEqual({
      ok: true,
      lines: [
        { variantId: '2', cellId: '10', qty: '1000', unitPrice: '0.5' },
        { variantId: '3', cellId: '11', qty: '4', unitPrice: '12.9' },
      ],
    });
  });

  it('reports every problem with its spreadsheet row, and imports nothing', () => {
    const csv =
      'sku,variant,cell,qty,unit_price\n' +
      'NOPE,,A-01-02,1,1\n' +
      'RES-TF-10K,,A-01-02,1,1\n' +
      'RES-TF-10K,package 9999,Z-9,0,abc\n';
    const r = importReceiptLines(csv, catalog);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.problems.map((p) => `${p.row}:${p.code}`)).toEqual([
      '2:UNKNOWN_SKU',
      '3:VARIANT_REQUIRED',
      '4:UNKNOWN_VARIANT',
      '4:UNKNOWN_CELL',
      '4:BAD_QTY',
      '4:BAD_PRICE',
    ]);
  });

  it('needs the header columns', () => {
    expect(importReceiptLines('sku,qty\nX,1', catalog)).toEqual({
      ok: false,
      problems: [{ row: 1, code: 'MISSING_COLUMNS', columns: ['cell', 'unit_price'] }],
    });
  });
});
