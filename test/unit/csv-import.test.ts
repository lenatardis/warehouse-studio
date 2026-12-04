import { describe, expect, it } from 'vitest';
import { CSV_TEMPLATE, importReceiptLines, parseCsv, parseExpiry } from '@/lib/csv-import';

const catalog = {
  products: [
    {
      sku: 'PARACETAMOL',
      variants: [
        { id: 1, label: 'strength 500 mg · form tablets · pack 20' },
        { id: 2, label: 'strength 200 mg · form tablets · pack 10' },
      ],
    },
    { sku: 'INSULIN-GLARGINE', variants: [{ id: 3, label: 'pens 5 × 3 ml' }] },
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
      lines: [
        {
          variantId: '1',
          cellId: '10',
          qty: '200',
          unitPrice: '18.40',
          lotNumber: 'PR40125',
          expiresAt: '2028-03-31',
        },
      ],
    });
  });

  it('matches loosely: case, spacing, attribute order, decimal comma, one-variant products', () => {
    const csv =
      'SKU;Variant;Cell;Qty;Unit price;Lot;Expires\n' +
      'paracetamol;Pack 10 · strength 200 mg · form tablets;a-01-02;1 000;0,5;ab-12;31.12.2027\n' +
      'INSULIN-GLARGINE;;B-02-03;4;612,9;G7781;2027-06-30\n';
    expect(importReceiptLines(csv, catalog)).toEqual({
      ok: true,
      lines: [
        {
          variantId: '2',
          cellId: '10',
          qty: '1000',
          unitPrice: '0.5',
          lotNumber: 'AB-12',
          expiresAt: '2027-12-31',
        },
        {
          variantId: '3',
          cellId: '11',
          qty: '4',
          unitPrice: '612.9',
          lotNumber: 'G7781',
          expiresAt: '2027-06-30',
        },
      ],
    });
  });

  it('reports every problem with its spreadsheet row, and imports nothing', () => {
    const csv =
      'sku,variant,cell,qty,unit_price,lot,expires\n' +
      'NOPE,,A-01-02,1,1,L1,2027-01-31\n' +
      'PARACETAMOL,,A-01-02,1,1,L1,2027-01-31\n' +
      'PARACETAMOL,strength 9 g,Z-9,0,abc,,31.02.2027\n';
    const r = importReceiptLines(csv, catalog);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.problems.map((p) => `${p.row}:${p.code}`)).toEqual([
      '2:UNKNOWN_SKU',
      '3:VARIANT_REQUIRED',
      '4:UNKNOWN_VARIANT',
      '4:UNKNOWN_CELL',
      '4:BAD_QTY',
      '4:BAD_PRICE',
      '4:BAD_LOT',
      '4:BAD_EXPIRY',
    ]);
  });

  it('needs the header columns', () => {
    expect(importReceiptLines('sku,qty\nX,1', catalog)).toEqual({
      ok: false,
      problems: [
        { row: 1, code: 'MISSING_COLUMNS', columns: ['cell', 'unit_price', 'lot', 'expires'] },
      ],
    });
  });
});

describe('parseExpiry', () => {
  it('reads ISO dates, Ukrainian dates and month-only pack dates', () => {
    expect(parseExpiry('2027-03-31')).toBe('2027-03-31');
    expect(parseExpiry('1.3.2027')).toBe('2027-03-01');
    expect(parseExpiry('02.2028')).toBe('2028-02-29'); // leap year
    expect(parseExpiry('02/2027')).toBe('2027-02-28');
    expect(parseExpiry('12.2027')).toBe('2027-12-31');
  });

  it('refuses dates that do not exist', () => {
    for (const v of ['2027-02-30', '31.04.2027', '13.2027', 'soon', ''])
      expect(parseExpiry(v)).toBeNull();
  });
});
