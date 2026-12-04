import { describe, expect, it } from 'vitest';
import { matchesCell, parseCellQuery } from '@/lib/cell-search';

describe('parseCellQuery', () => {
  it('reads full and partial codes', () => {
    expect(parseCellQuery('A-02-03')).toEqual({ aisle: 'A', rack: 2, shelf: 3 });
    expect(parseCellQuery('a 2 3')).toEqual({ aisle: 'A', rack: 2, shelf: 3 });
    expect(parseCellQuery('b-01')).toEqual({ aisle: 'B', rack: 1 });
    expect(parseCellQuery('C')).toEqual({ aisle: 'C' });
    expect(parseCellQuery('02')).toEqual({ rack: 2 });
    expect(parseCellQuery('0203')).toEqual({ rack: 2, shelf: 3 });
    expect(parseCellQuery('')).toEqual({});
  });
  it('accepts Cyrillic look-alikes and a warehouse code', () => {
    expect(parseCellQuery('В-01-02')).toEqual({ aisle: 'B', rack: 1, shelf: 2 });
    expect(parseCellQuery('к 1')).toEqual({ aisle: 'K', rack: 1 });
    expect(parseCellQuery('LVIV A-01')).toEqual({ warehouse: 'LVIV', aisle: 'A', rack: 1 });
  });
});

describe('matchesCell', () => {
  const cell = {
    warehouse: 'KYIV',
    aisle: 'A',
    rack: 2,
    shelf: 3,
    status: 'nearlyFull' as const,
    storage: 'ROOM',
    expired: 0,
  };
  it('matches on every part given', () => {
    expect(matchesCell(cell, { aisle: 'A', rack: 2 })).toBe(true);
    expect(matchesCell(cell, { aisle: 'A', rack: 2, shelf: 1 })).toBe(false);
    expect(matchesCell(cell, { warehouse: 'LV' })).toBe(false);
  });
  it('applies the status filter', () => {
    expect(matchesCell(cell, {}, 'nearlyFull')).toBe(true);
    expect(matchesCell(cell, {}, 'empty')).toBe(false);
    expect(matchesCell(cell, {}, 'cold')).toBe(false);
    expect(matchesCell({ ...cell, expired: 4 }, { aisle: 'A' }, 'expired')).toBe(true);
  });
});
