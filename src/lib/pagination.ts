/** A page number to show, or a gap ("…") between two of them. */
export type PageItem = number | 'gap';

/**
 * The page numbers to show: always the first and last page, the current one
 * and its neighbours; a gap stands for two or more hidden pages (a single
 * hidden page is shown instead, since "…" would take the same room).
 * pageItems(6, 12) → [1, 'gap', 5, 6, 7, 'gap', 12]
 */
export function pageItems(page: number, totalPages: number, around = 1): PageItem[] {
  if (totalPages < 1) return [];
  const current = Math.min(Math.max(1, page), totalPages);
  const shown = new Set([1, totalPages]);
  for (let p = current - around; p <= current + around; p++) {
    if (p >= 1 && p <= totalPages) shown.add(p);
  }
  const pages = [...shown].sort((a, b) => a - b);
  const items: PageItem[] = [];
  pages.forEach((p, i) => {
    const prev = pages[i - 1];
    if (prev !== undefined) {
      if (p - prev === 2) items.push(prev + 1);
      else if (p - prev > 2) items.push('gap');
    }
    items.push(p);
  });
  return items;
}
