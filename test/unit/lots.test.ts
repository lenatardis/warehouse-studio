import { describe, expect, it } from 'vitest';
import { daysLeft, expiryStatus, normalizeLotNumber, parseDate, today } from '@/lib/lots';

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe('today', () => {
  it('is the calendar date in Kyiv, not in UTC', () => {
    // 23:30 UTC on Dec 31 is already Jan 1 in Kyiv (UTC+2).
    expect(today(new Date('2026-12-31T23:30:00Z'))).toEqual(d('2027-01-01'));
    // Summer time (UTC+3): 20:59 UTC is still the same day, 21:00 the next.
    expect(today(new Date('2027-06-30T20:59:00Z'))).toEqual(d('2027-06-30'));
    expect(today(new Date('2027-06-30T21:00:00Z'))).toEqual(d('2027-07-01'));
  });
});

describe('expiryStatus', () => {
  const now = d('2027-01-10');
  it('expires after its date, and is "soon" within 90 days', () => {
    expect(expiryStatus(d('2027-01-09'), now)).toBe('expired');
    expect(expiryStatus(d('2027-01-10'), now)).toBe('soon'); // last day: still sellable
    expect(expiryStatus(d('2027-04-10'), now)).toBe('soon'); // 90 days
    expect(expiryStatus(d('2027-04-11'), now)).toBe('ok');
    expect(daysLeft(d('2027-01-20'), now)).toBe(10);
  });
});

describe('parseDate', () => {
  it('takes real calendar dates only', () => {
    expect(parseDate('2028-02-29')).toEqual(d('2028-02-29'));
    for (const v of ['2027-02-29', '2027-13-01', '27-01-01', '2027-1-1', ''])
      expect(parseDate(v)).toBeNull();
  });
});

describe('normalizeLotNumber', () => {
  it('upper-cases and trims, allows - / . only', () => {
    expect(normalizeLotNumber('  pr40125 ')).toBe('PR40125');
    expect(normalizeLotNumber('AB-12/3.4')).toBe('AB-12/3.4');
    for (const v of ['', '-AB', 'A B', 'ЛОТ1', 'X'.repeat(31)])
      expect(normalizeLotNumber(v)).toBeNull();
  });
});
