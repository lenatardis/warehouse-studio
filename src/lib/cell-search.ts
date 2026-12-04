/**
 * Finding cells on the map: a typed code ("A-02-03", "a 2 3", "0203", "02",
 * "KYIV B-01") plus optional aisle and status filters. Pure, so the parsing
 * is unit-tested.
 */
import type { FillStatus } from './cells';

export const CELL_FILTERS = ['nearlyFull', 'empty', 'expired', 'cold'] as const;
export type CellFilter = (typeof CELL_FILTERS)[number];

export type CellQuery = {
  warehouse?: string;
  aisle?: string;
  rack?: number;
  shelf?: number;
};

type SearchableCell = {
  warehouse: string;
  aisle: string;
  rack: number;
  shelf: number;
  status: FillStatus;
  storage: string;
  expired: number;
};

// Cyrillic letters people type for the Latin aisle letters on a Ukrainian
// keyboard (А, В, С, К look the same; Д is D).
const LOOKALIKE: Record<string, string> = {
  А: 'A',
  В: 'B',
  С: 'C',
  Д: 'D',
  К: 'K',
  Е: 'E',
  Н: 'H',
  М: 'M',
};

/** "A-02-03" → { aisle: "A", rack: 2, shelf: 3 }; "0203" → { rack: 2, shelf: 3 }. */
export function parseCellQuery(text: string): CellQuery {
  const upper = text
    .toUpperCase()
    .replace(/[АВСДКЕНМ]/g, (c) => LOOKALIKE[c] ?? c)
    .trim();
  const tokens = upper.match(/[A-Z]+|\d+/g) ?? [];
  const query: CellQuery = {};
  const numbers: number[] = [];
  for (const token of tokens) {
    if (/^\d+$/.test(token)) {
      // "0203": rack and shelf typed without a separator
      if (token.length === 4 && numbers.length === 0) {
        numbers.push(Number(token.slice(0, 2)), Number(token.slice(2)));
      } else numbers.push(Number(token));
    } else if (token.length === 1) query.aisle ??= token;
    else query.warehouse ??= token;
  }
  if (numbers[0] !== undefined) query.rack = numbers[0];
  if (numbers[1] !== undefined) query.shelf = numbers[1];
  return query;
}

export function matchesCell(cell: SearchableCell, query: CellQuery, filter?: CellFilter): boolean {
  if (query.warehouse && !cell.warehouse.startsWith(query.warehouse)) return false;
  if (query.aisle && cell.aisle !== query.aisle) return false;
  if (query.rack !== undefined && cell.rack !== query.rack) return false;
  if (query.shelf !== undefined && cell.shelf !== query.shelf) return false;
  switch (filter) {
    case 'nearlyFull':
      return cell.status === 'nearlyFull' || cell.status === 'full';
    case 'empty':
      return cell.status === 'empty';
    case 'expired':
      return cell.expired > 0;
    case 'cold':
      return cell.storage === 'COLD';
    default:
      return true;
  }
}

/** Whether a query or filter asks for anything (else the results panel stays closed). */
export const isActive = (query: CellQuery, filter?: CellFilter) =>
  filter !== undefined || Object.keys(query).length > 0;
