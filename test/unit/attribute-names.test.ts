import { describe, expect, it } from 'vitest';
import { attributeLabel, canonicalKey, canonicalValue, localValue } from '@/lib/attribute-names';
import { formatAttributes, normalizeAttributes } from '@/lib/variants';

describe('attribute names and values in two languages', () => {
  it('labels keys in the visitor language', () => {
    expect(attributeLabel('pack', 'uk')).toBe('упаковка');
    expect(attributeLabel('pack', 'en')).toBe('pack');
    expect(attributeLabel('max_current', 'uk')).toBe('max current');
  });
  it('stores Ukrainian input in the canonical spelling', () => {
    expect(canonicalKey('Дозування')).toBe('strength');
    expect(canonicalKey(' Max  current ')).toBe('max_current');
    expect(canonicalValue('500 мг')).toBe('500 mg');
    expect(canonicalValue('Таблетки')).toBe('tablets');
    expect(canonicalValue('5 × 3 мл')).toBe('5 × 3 ml');
    expect(canonicalValue('100 ОД/мл')).toBe('100 U/ml');
    expect(canonicalValue('20G')).toBe('20G');
  });
  it('round-trips: typed in Ukrainian, shown in both languages', () => {
    const r = normalizeAttributes([
      { key: 'дозування', value: '500 мг' },
      { key: 'форма', value: 'таблетки' },
    ]);
    expect(r).toEqual({ ok: true, attributes: { strength: '500 mg', form: 'tablets' } });
    if (!r.ok) return;
    expect(formatAttributes(r.attributes, 'en')).toBe('strength 500 mg · form tablets');
    expect(formatAttributes(r.attributes, 'uk')).toBe('дозування 500 мг · форма таблетки');
  });
  it('leaves words that only contain a unit alone', () => {
    expect(localValue('gel', 'uk')).toBe('гель');
    expect(localValue('midstream', 'uk')).toBe('струминний');
    expect(localValue('mg and gm', 'uk')).toBe('мг and gm');
  });
});
