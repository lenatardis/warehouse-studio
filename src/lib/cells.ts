/** A cell's page: cell codes are unique within a warehouse, so the URL names both. */
export const cellHref = (warehouse: string, code: string) => `/cells/${warehouse}/${code}`;

/** Cell codes look like `A-01-03`: aisle, rack, shelf. */
export function parseCellCode(code: string) {
  const [aisle = '?', rack = '0', shelf = '0'] = code.split('-');
  return { aisle, rack: Number(rack), shelf: Number(shelf) };
}

/** At or above this share of capacity a cell is flagged as nearly full. */
export const NEARLY_FULL = 0.85;

export type FillStatus = 'empty' | 'ok' | 'nearlyFull' | 'full';

export function fillStatus(qty: number, capacity: number): FillStatus {
  if (qty <= 0) return 'empty';
  if (qty >= capacity) return 'full';
  return qty / capacity >= NEARLY_FULL ? 'nearlyFull' : 'ok';
}

/** Step on the fill scale: 0 = empty, 1..5 = up to 20 / 40 / 60 / 80 / 100 %. */
export function fillStep(qty: number, capacity: number): 0 | 1 | 2 | 3 | 4 | 5 {
  if (qty <= 0 || capacity <= 0) return 0;
  const ratio = Math.min(qty / capacity, 1);
  return Math.max(1, Math.ceil(ratio * 5)) as 1 | 2 | 3 | 4 | 5;
}

/** Background + label colour per step (validated: labels ≥ 4.5:1 on each fill). */
export const FILL_STEP_CLASS = [
  'bg-background text-foreground border-dashed',
  'bg-fill-1 text-fill-ink',
  'bg-fill-2 text-fill-ink',
  'bg-fill-3 text-fill-ink',
  'bg-fill-4 text-white',
  'bg-fill-5 text-white',
] as const;

/** Upper bound (in %) of each step, for the legend. */
export const FILL_STEP_MAX = [0, 20, 40, 60, 80, 100] as const;

/**
 * Average fill of a group of cells, in %: the mean of each cell's own fill
 * (capped at 100%). It doesn't depend on units, so cells holding pieces and
 * cells holding metres of cable can be averaged together.
 */
export function averageFill(cells: { qty: number; capacity: number }[]): number {
  if (cells.length === 0) return 0;
  const sum = cells.reduce((s, c) => s + (c.capacity > 0 ? Math.min(c.qty / c.capacity, 1) : 0), 0);
  return Math.round((sum / cells.length) * 100);
}

/**
 * Cells that can take `qty` more, in the same aisle as `near` (the cell that
 * didn't fit): each aisle holds one kind of goods (small parts, modules,
 * cable reels), so a line never gets sent to the wrong kind of shelf. Tightest
 * fit first, so big empty cells stay free for big deliveries. `free` is each
 * cell's room after everything already planned for it.
 */
export function suggestCells<C extends { id: number; code: string; free: number }>(
  cells: C[],
  qty: number,
  near: string,
  limit = 3,
): C[] {
  const aisle = parseCellCode(near).aisle;
  return cells
    .filter((c) => c.free >= qty && c.code !== near && parseCellCode(c.code).aisle === aisle)
    .sort((a, b) => a.free - b.free || a.code.localeCompare(b.code))
    .slice(0, limit);
}
