/**
 * Search the help texts by meaning (retrieval for the assistant).
 *
 * The passages (help-corpus.ts) are embedded once and kept in Postgres
 * (HelpChunk). Before a search, the stored set is compared with the current
 * texts by hash: new or edited passages are embedded, removed ones deleted.
 * So after a deploy that changes a help text, the first help question
 * re-embeds just that passage. Ranking is cosine similarity in memory: a few
 * hundred vectors, no vector extension needed.
 */
import { createHash } from 'node:crypto';
import type { PrismaClient } from '@/generated/prisma/client';
import { helpCorpus, similarity, type HelpPassage } from './help-corpus';

export const EMBEDDING_MODEL = 'gemini-embedding-2';
/** Passages per embedding request. */
const BATCH = 50;
/** Below this similarity a passage isn't about the question. */
const MIN_SCORE = 0.55;

/** Turns texts into vectors: documents for passages, a query for the question. */
export type Embedder = {
  documents: (passages: { title: string; text: string }[]) => Promise<number[][]>;
  query: (text: string) => Promise<number[]>;
};

const hashOf = (p: HelpPassage) =>
  createHash('sha256')
    .update(`${EMBEDDING_MODEL}\n${p.title}\n${p.text}\n${p.href ?? ''}`)
    .digest('hex');

type Stored = {
  id: string;
  locale: string;
  title: string;
  text: string;
  href: string | null;
  embedding: number[];
};

/** In memory per server instance, keyed by the corpus version, so a warm instance skips the database check. */
let cache: { version: string; chunks: Stored[] } | null = null;

/** Bring the stored passages in line with the current texts. Returns them. */
export async function syncHelpIndex(db: PrismaClient, embed: Embedder): Promise<Stored[]> {
  const corpus = helpCorpus().map((p) => ({ ...p, hash: hashOf(p) }));
  const version = createHash('sha256')
    .update(corpus.map((p) => p.hash).join())
    .digest('hex');
  if (cache?.version === version) return cache.chunks;

  const chunks = await db.$transaction(
    async (tx) => {
      // One instance at a time updates the index; the others wait, then see it done.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('help-index'))`;
      const stored = await tx.helpChunk.findMany({ select: { id: true, hash: true } });
      const known = new Map(stored.map((s) => [s.id, s.hash]));
      const stale = corpus.filter((p) => known.get(p.id) !== p.hash);
      for (let i = 0; i < stale.length; i += BATCH) {
        const batch = stale.slice(i, i + BATCH);
        const vectors = await embed.documents(batch);
        if (vectors.length !== batch.length) throw new Error('embedding count mismatch');
        for (const [j, p] of batch.entries()) {
          const data = {
            locale: p.locale,
            title: p.title,
            text: p.text,
            href: p.href,
            hash: p.hash,
            embedding: vectors[j]!,
          };
          await tx.helpChunk.upsert({
            where: { id: p.id },
            create: { id: p.id, ...data },
            update: data,
          });
        }
      }
      const ids = new Set(corpus.map((p) => p.id));
      const removed = stored.filter((s) => !ids.has(s.id)).map((s) => s.id);
      if (removed.length) await tx.helpChunk.deleteMany({ where: { id: { in: removed } } });
      return tx.helpChunk.findMany({
        select: { id: true, locale: true, title: true, text: true, href: true, embedding: true },
      });
    },
    { timeout: 60_000, maxWait: 30_000 },
  );
  cache = { version, chunks };
  return chunks;
}

/** The passages that best answer a question, in the visitor's language. */
export async function searchHelp(
  db: PrismaClient,
  embed: Embedder,
  question: string,
  locale: string,
  limit = 3,
) {
  const chunks = await syncHelpIndex(db, embed);
  const vector = await embed.query(question);
  const lang = locale === 'uk' ? 'uk' : 'en';
  return chunks
    .filter((c) => c.locale === lang)
    .map((c) => ({ ...c, score: similarity(vector, c.embedding) }))
    .filter((c) => c.score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ title, text, href, score }) => ({
      title,
      text,
      href,
      score: Math.round(score * 100) / 100,
    }));
}

/** Forget the in-memory copy (tests). */
export const resetHelpCache = () => {
  cache = null;
};
