import 'server-only';
import { prisma } from '@/lib/prisma';
import { fillStatus, fillStep, parseCellCode, type FillStatus } from '@/lib/cells';
import type { Storage, UnitOfMeasure } from '@/generated/prisma/client';
import { today } from '@/lib/lots';

export type CellView = {
  code: string;
  /** The warehouse's code, e.g. "KYIV" (cell codes repeat across warehouses). */
  warehouse: string;
  aisle: string;
  rack: number;
  shelf: number;
  capacity: number;
  qty: number;
  /** Rounded fill percentage, for display. */
  pct: number;
  /** Distinct variants stored in the cell. */
  items: number;
  /** Unit of the stored goods; null for an empty cell. */
  uom: UnitOfMeasure | null;
  status: FillStatus;
  step: ReturnType<typeof fillStep>;
  storage: Storage;
  /** Quantity of expired lots still in the cell (to quarantine or write off). */
  expired: number;
};

type UnitRow = { qty: number; variantId: number; uom: UnitOfMeasure; expiresAt: Date };

export function toCellView(
  warehouse: string,
  code: string,
  capacity: number,
  storage: Storage,
  units: UnitRow[],
  now: Date = today(),
): CellView {
  const qty = units.reduce((sum, u) => sum + u.qty, 0);
  return {
    code,
    warehouse,
    ...parseCellCode(code),
    capacity,
    qty,
    pct: capacity > 0 ? Math.round((qty / capacity) * 100) : 0,
    items: new Set(units.map((u) => u.variantId)).size,
    uom: units[0]?.uom ?? null,
    status: fillStatus(qty, capacity),
    step: fillStep(qty, capacity),
    storage,
    expired: units.filter((u) => u.expiresAt < now).reduce((sum, u) => sum + u.qty, 0),
  };
}

/** Cells of one warehouse (or of all, without an id), with their fill and contents. */
export async function loadCells(warehouseId?: number): Promise<(CellView & { id: number })[]> {
  const cells = await prisma.cell.findMany({
    where: warehouseId ? { warehouseId } : {},
    orderBy: [{ warehouseId: 'asc' }, { code: 'asc' }],
    select: {
      id: true,
      code: true,
      warehouse: { select: { code: true } },
      capacity: true,
      storage: true,
      units: {
        where: { qty: { gt: 0 } },
        select: {
          qty: true,
          variantId: true,
          lot: { select: { expiresAt: true } },
          variant: { select: { product: { select: { uom: true } } } },
        },
      },
    },
  });

  const now = today();
  return cells.map((c) => ({
    id: c.id,
    ...toCellView(c.warehouse.code, c.code, c.capacity, c.storage, c.units.map(toUnitRow), now),
  }));
}

export function toUnitRow(u: {
  qty: number;
  variantId: number;
  lot: { expiresAt: Date };
  variant: { product: { uom: UnitOfMeasure } };
}): UnitRow {
  return {
    qty: u.qty,
    variantId: u.variantId,
    uom: u.variant.product.uom,
    expiresAt: u.lot.expiresAt,
  };
}
