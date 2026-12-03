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
