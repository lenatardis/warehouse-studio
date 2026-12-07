import { beforeEach, describe, expect, it } from 'vitest';
import {
  resetHelpCache,
  searchHelp,
  syncHelpIndex,
  type Embedder,
} from '@/lib/assistant/help-index';
import { helpCorpus } from '@/lib/assistant/help-corpus';
import { db, withCleanDatabase } from './helpers';

withCleanDatabase();
beforeEach(() => resetHelpCache());

/** A fake embedder: one dimension per keyword, so tests don't call Google. */
const WORDS = ['cancel', 'fefo', 'transit', 'rate'];
const vec = (text: string) => WORDS.map((w) => (text.toLowerCase().includes(w) ? 1 : 0.01));
function fakeEmbedder() {
  const calls = { documents: 0, passages: 0 };
  const embedder: Embedder = {
    documents: async (ps) => {
      calls.documents++;
      calls.passages += ps.length;
      return ps.map((p) => vec(`${p.title} ${p.text}`));
    },
    query: async (q) => vec(q),
  };
  return { embedder, calls };
}

describe('assistant help index', () => {
  it('embeds every passage once, then only what changed', async () => {
    const total = helpCorpus().length;
    const first = fakeEmbedder();
    await syncHelpIndex(db, first.embedder);
    expect(first.calls.passages).toBe(total);
    expect(await db.helpChunk.count()).toBe(total);

    // Nothing changed: no embedding requests at all.
    resetHelpCache();
    const second = fakeEmbedder();
    await syncHelpIndex(db, second.embedder);
    expect(second.calls.documents).toBe(0);

    // One passage edited (its hash no longer matches) and one stray row: fixed up.
    await db.helpChunk.update({ where: { id: 'en:tip.fefo' }, data: { hash: 'old' } });
    await db.helpChunk.create({
      data: {
        id: 'en:gone',
        locale: 'en',
        title: 't',
        text: 'x',
        hash: 'h',
        embedding: [1, 0, 0, 0],
      },
    });
    resetHelpCache();
    const third = fakeEmbedder();
    await syncHelpIndex(db, third.embedder);
    expect(third.calls.passages).toBe(1);
    expect(await db.helpChunk.findUnique({ where: { id: 'en:gone' } })).toBeNull();
  });

  it('returns the closest passages in the visitor language only', async () => {
    const { embedder } = fakeEmbedder();
    const hits = await searchHelp(db, embedder, 'How do I cancel a receipt?', 'en');
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]!.text.toLowerCase()).toContain('cancel');
    const all = await db.helpChunk.findMany({ where: { text: { in: hits.map((h) => h.text) } } });
    expect(all.every((c) => c.locale === 'en')).toBe(true);
  });

  it('returns nothing when no passage is close enough', async () => {
    const { embedder } = fakeEmbedder();
    const silent: Embedder = { ...embedder, query: async () => [0, 0, 0, 0] };
    expect(await searchHelp(db, silent, 'poem about cats', 'en')).toEqual([]);
  });
});
