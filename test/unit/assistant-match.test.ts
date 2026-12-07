import { describe, expect, it } from 'vitest';
import { bestMatches, distance, matchScore, normalize } from '@/lib/assistant/match';

const products = [
  { sku: 'MED-102', name: 'Nurofen (ibuprofen)', nameUk: 'Нурофен (ібупрофен)' },
  { sku: 'MED-103', name: 'Citramon', nameUk: 'Цитрамон' },
  { sku: 'MED-106', name: 'Aspirin Cardio', nameUk: 'Аспірин Кардіо' },
  { sku: 'VIT-103', name: 'Omega-3, fish oil', nameUk: 'Омега-3, риб’ячий жир' },
];
const find = (q: string) =>
  bestMatches(q, products, (p) => [p.name, p.nameUk, p.sku]).map((p) => p.sku);

describe('assistant name matching', () => {
  it('normalizes case, punctuation, apostrophes and accents', () => {
    // Both sides are folded the same way, so "й"/"и" and "ї"/"і" typos still match.
    expect(normalize('  Риб’ячий  ЖИР! ')).toBe('рибячии жир');
    expect(normalize('Їжак')).toBe(normalize('іжак'));
    expect(normalize('MED-102')).toBe('med 102');
  });

  it('counts edits and stops early above the limit', () => {
    expect(distance('nuofen', 'nurofen')).toBe(1);
    expect(distance('abc', 'xyzxyz', 1)).toBe(2);
  });

  it('finds a product despite a typo, in either language', () => {
    expect(find('Nuofen')[0]).toBe('MED-102');
    expect(find('нуровен')[0]).toBe('MED-102');
    expect(find('цитрамон')[0]).toBe('MED-103');
  });

  it('finds by SKU however it is typed', () => {
    expect(find('med 102')[0]).toBe('MED-102');
    expect(find('MED-106')[0]).toBe('MED-106');
  });

  it('needs every word of a multi-word query to match', () => {
    expect(find('aspirin cardio')[0]).toBe('MED-106');
    expect(find('aspirin paracetamol')).toEqual([]);
  });

  it('returns nothing for unrelated text', () => {
    expect(find('tell me a joke')).toEqual([]);
    expect(matchScore('', ['Nurofen'])).toBe(0);
  });
});
