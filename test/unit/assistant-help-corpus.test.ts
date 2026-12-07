import { describe, expect, it } from 'vitest';
import { helpCorpus, similarity } from '@/lib/assistant/help-corpus';

describe('assistant help corpus', () => {
  const corpus = helpCorpus();
  const ids = (locale: string) =>
    corpus
      .filter((p) => p.locale === locale)
      .map((p) => p.id.slice(3))
      .sort();

  it('has the same passages in both languages, with unique ids', () => {
    expect(ids('en')).toEqual(ids('uk'));
    expect(new Set(corpus.map((p) => p.id)).size).toBe(corpus.length);
    expect(ids('en').length).toBeGreaterThan(25);
  });

  it('has no empty texts and no unfilled placeholders', () => {
    for (const p of corpus) {
      expect(p.text.length, p.id).toBeGreaterThan(20);
      expect(p.text, p.id).not.toMatch(/[{}]/);
      expect(p.title, p.id).not.toMatch(/[{}]/);
    }
  });

  it('links only to app pages', () => {
    for (const p of corpus) if (p.href) expect(p.href, p.id).toMatch(/^\/[a-z/]*$/);
  });

  it('measures cosine similarity', () => {
    expect(similarity([1, 0], [1, 0])).toBeCloseTo(1);
    expect(similarity([1, 0], [0, 1])).toBeCloseTo(0);
    expect(similarity([0, 0], [1, 0])).toBe(0);
  });
});
