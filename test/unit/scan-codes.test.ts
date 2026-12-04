import { describe, expect, it } from 'vitest';
import { cellLink, lotLink, parseScan, scanPath } from '@/lib/scan-codes';

describe('parseScan', () => {
  it('reads the links printed on labels, from any host', () => {
    const origin = 'https://warehousestudio.vercel.app';
    expect(parseScan(cellLink(origin, 'KYIV', 'A-01-02'))).toEqual({
      kind: 'cell',
      warehouse: 'KYIV',
      code: 'A-01-02',
    });
    expect(parseScan(lotLink('http://localhost:3000', 42))).toEqual({ kind: 'lot', lotId: 42 });
  });

  it('reads paths and the short forms people type or scanners send', () => {
    const cell = { kind: 'cell', warehouse: 'LVIV', code: 'K-01-03' };
    for (const text of ['/cells/LVIV/K-01-03', 'lviv k-01-03', 'LVIV/K-01-03', ' LVIV · K-01-03 '])
      expect(parseScan(text)).toEqual(cell);
    expect(parseScan('/lots/7/')).toEqual({ kind: 'lot', lotId: 7 });
  });

  it("refuses anything that isn't one of ours", () => {
    for (const text of [
      '',
      'hello',
      'https://example.com/',
      '/cells/KYIV',
      '/lots/abc',
      'http://[bad',
    ])
      expect(parseScan(text)).toBeNull();
  });

  it('turns a scan into the page to open', () => {
    expect(scanPath({ kind: 'cell', warehouse: 'KYIV', code: 'B-02-01' })).toBe(
      '/cells/KYIV/B-02-01',
    );
    expect(scanPath({ kind: 'lot', lotId: 3 })).toBe('/lots/3');
  });
});
