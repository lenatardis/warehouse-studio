import { describe, expect, it } from 'vitest';
import { formatAttributes, normalizeAttributes, toPairs } from '@/lib/variants';

describe('normalizeAttributes', () => {
  it('normalises names and spacing, and ignores blank rows', () => {
    expect(
      normalizeAttributes([
        { key: ' Max  Current ', value: ' 2   A ' },
        { key: '', value: '' },
      ]),
    ).toEqual({
      ok: true,
      attributes: { max_current: '2 A' },
    });
  });

  it.each([
    [[{ key: '', value: '' }], 'EMPTY'],
    [[{ key: '', value: '0805' }], 'KEY_REQUIRED'],
    [[{ key: 'package', value: ' ' }], 'VALUE_REQUIRED'],
    [
      [
        { key: 'Package', value: '0805' },
        { key: 'package', value: '1206' },
      ],
      'DUPLICATE_KEY',
    ],
    [[{ key: 'k'.repeat(31), value: 'v' }], 'TOO_LONG'],
    [Array.from({ length: 9 }, (_, i) => ({ key: `k${i}`, value: 'v' })), 'TOO_MANY'],
  ])('refuses %j with %s', (pairs, code) => {
    const r = normalizeAttributes(pairs);
    expect(r.ok ? 'OK' : r.error.code).toBe(code);
  });
});

describe('formatting', () => {
  it('shows attributes as one readable line', () => {
    expect(formatAttributes({ package: '0805', max_current: '2 A' })).toBe(
      'package 0805 · max current 2 A',
    );
    // Strength, form, pack size first, whatever order the database returns them in;
    // other attributes after them.
    expect(
      formatAttributes({ form: 'tablets', pack: 20, coating: 'film', strength: '500 mg' }),
    ).toBe('strength 500 mg · form tablets · pack 20 · coating film');
    expect(formatAttributes({})).toBe('-');
    expect(formatAttributes(null)).toBe('-');
  });

  it('round-trips to editable pairs', () => {
    expect(toPairs({ max_current: '2 A' })).toEqual([{ key: 'max current', value: '2 A' }]);
    expect(toPairs(['not', 'an object'])).toEqual([]);
  });
});

describe('in Ukrainian', () => {
  it('translates attribute names, dosage forms and units, and keeps the rest as typed', () => {
    expect(formatAttributes({ strength: '500 mg', form: 'coated tablets', pack: 20 }, 'uk')).toBe(
      'дозування 500 мг · форма таблетки, вкриті оболонкою · упаковка 20',
    );
    expect(formatAttributes({ strength: '100 U/ml', pack: '5 × 3 ml' }, 'uk')).toBe(
      'дозування 100 ОД/мл · упаковка 5 × 3 мл',
    );
    expect(formatAttributes({ size: 'M', max_current: '2 A' }, 'uk')).toBe(
      'розмір M · max current 2 A',
    );
    expect(formatAttributes({ weight: '100 g', strength: '15 000 IU/ml' }, 'uk')).toBe(
      'дозування 15 000 МО/мл · маса 100 г',
    );
  });
});
