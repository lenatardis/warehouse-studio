/**
 * Forgiving name matching for the assistant: "nuofen" finds "Nurofen
 * (ibuprofen)", "нурофен" finds "Нурофен", "med 102" finds "MED-102".
 * Pure, so it's unit-tested; the catalogue is small enough to score in memory.
 */

/** Lower case, no accents, letters and digits only, single spaces. */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[’'`ʼ]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Edit distance (insertions, deletions, substitutions), with an early exit above `max`. */
export function distance(a: string, b: string, max = Infinity): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const v = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + cost);
      row.push(v);
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
    prev = row;
  }
  return prev[b.length]!;
}

/** How well one query word matches one word of a name: 1 exact, down to 0. */
function wordScore(q: string, w: string): number {
  if (q === w) return 1;
  if (q.length >= 3 && w.startsWith(q)) return 0.9;
  // Allow about one typo per 4 letters.
  const max = Math.max(1, Math.floor(Math.max(q.length, w.length) / 4));
  const d = distance(q, w, max);
  return d > max ? 0 : 0.85 - (0.25 * d) / max;
}

/**
 * Score a query against a record's texts (name, translated name, SKU…):
 * 0 = no match, 1 = perfect. Every query word must match some word.
 */
export function matchScore(query: string, texts: (string | null | undefined)[]): number {
  const q = normalize(query);
  if (!q) return 0;
  let best = 0;
  for (const text of texts) {
    if (!text) continue;
    const t = normalize(text);
    if (!t) continue;
    if (t === q) return 1;
    // "med 102" against "med 102", or a phrase inside a longer name.
    if (t.includes(q) || t.replace(/ /g, '').includes(q.replace(/ /g, ''))) {
      best = Math.max(best, 0.95);
      continue;
    }
    const words = t.split(' ');
    const scores = q.split(' ').map((qw) => Math.max(0, ...words.map((w) => wordScore(qw, w))));
    const min = Math.min(...scores);
    if (min > 0) best = Math.max(best, scores.reduce((s, x) => s + x, 0) / scores.length);
  }
  return best;
}

/** The best matches, best first, above a threshold. */
export function bestMatches<T>(
  query: string,
  items: T[],
  texts: (item: T) => (string | null | undefined)[],
  limit = 5,
  threshold = 0.6,
): T[] {
  return items
    .map((item) => ({ item, score: matchScore(query, texts(item)) }))
    .filter((m) => m.score >= threshold)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((m) => m.item);
}
