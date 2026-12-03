import { describe, expect, it } from 'vitest';
import { averageFill, fillStatus, fillStep, parseCellCode } from '@/lib/cells';
import { endOfDay, startOfDay } from '@/lib/dates';

describe('cells', () => {
  it('parses aisle-rack-shelf codes', () => {
    expect(parseCellCode('B-02-03')).toEqual({ aisle: 'B', rack: 2, shelf: 3 });
  });

  it('flags fill levels', () => {
    expect(fillStatus(0, 100)).toBe('empty');
    expect(fillStatus(84, 100)).toBe('ok');
    expect(fillStatus(85, 100)).toBe('nearlyFull');
    expect(fillStatus(100, 100)).toBe('full');
    expect([0, 1, 20, 21, 100, 150].map((q) => fillStep(q, 100))).toEqual([0, 1, 1, 2, 5, 5]);
  });

  it('averages each cell’s own fill, capped at 100%, so pieces and metres mix', () => {
    expect(averageFill([])).toBe(0);
    expect(
      averageFill([
        { qty: 5000, capacity: 5000 },
        { qty: 0, capacity: 600 },
      ]),
    ).toBe(50);
    expect(
      averageFill([
        { qty: 150, capacity: 100 },
        { qty: 50, capacity: 100 },
      ]),
    ).toBe(75);
  });
});

describe('Kyiv calendar days', () => {
  it('start at local midnight in summer (UTC+3) and winter (UTC+2)', () => {
    expect(startOfDay('2026-09-14').toISOString()).toBe('2026-09-13T21:00:00.000Z');
    expect(startOfDay('2026-12-03').toISOString()).toBe('2026-12-02T22:00:00.000Z');
  });

  it('handle the nights the clocks change', () => {
    // 2026-03-29: clocks go forward; the day is 23 hours long.
    expect(endOfDay('2026-03-29').getTime() - startOfDay('2026-03-29').getTime()).toBe(
      23 * 3600_000,
    );
    // 2026-10-25: clocks go back; 25 hours.
    expect(endOfDay('2026-10-25').getTime() - startOfDay('2026-10-25').getTime()).toBe(
      25 * 3600_000,
    );
  });
});
