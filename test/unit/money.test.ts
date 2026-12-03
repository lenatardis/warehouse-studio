import { describe, expect, it } from 'vitest';
import {
  centsToString,
  isDecimal,
  lineTotalCents,
  sumLinesCents,
  toBaseCents,
  toCents,
  toUnits,
} from '@/lib/money';

describe('money', () => {
  it('parses decimals exactly into integer units', () => {
    expect(toUnits('12.5', 4)).toBe(125000n);
    expect(toUnits('-0.01', 2)).toBe(-1n);
    expect(toCents(0.1)).toBe(10n);
    expect(() => toUnits('1.234', 2)).toThrow();
    expect(() => toUnits('1e3', 2)).toThrow();
  });

  it('adds without float errors: 0.1 + 0.2 is 0.30', () => {
    expect(centsToString(toCents('0.1') + toCents('0.2'))).toBe('0.30');
  });

  it('rounds line totals half away from zero, as invoices do', () => {
    expect(lineTotalCents(1, '0.0050')).toBe(1n); // 0.005 → 0.01
    expect(lineTotalCents(1, '0.0049')).toBe(0n);
    expect(lineTotalCents(3, '0.3333')).toBe(100n); // 0.9999 → 1.00
    expect(
      sumLinesCents([
        { qty: 1000, unitPrice: '0.0125' },
        { qty: 2, unitPrice: '1.10' },
      ]),
    ).toBe(1470n);
  });

  it('converts to the base currency with a 6-decimal rate', () => {
    expect(toBaseCents(100_00n, '41.238812')).toBe(4123_88n);
    expect(toBaseCents(1n, '0.5')).toBe(1n); // half a cent rounds up
  });

  it('formats cents plainly, sign included', () => {
    expect(centsToString(123456n)).toBe('1234.56');
    expect(centsToString(-5n)).toBe('-0.05');
    expect(centsToString(0n)).toBe('0.00');
  });

  it('validates user input', () => {
    expect(isDecimal(' 12.50 ', 2)).toBe(true);
    expect(isDecimal('12.505', 2)).toBe(false);
    expect(isDecimal('-1', 2)).toBe(false);
    expect(isDecimal('abc', 2)).toBe(false);
  });
});
