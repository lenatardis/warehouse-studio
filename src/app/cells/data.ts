import 'server-only';
import { prisma } from '@/lib/prisma';
import { fillStatus, fillStep, parseCellCode, type FillStatus } from '@/lib/cells';
import type { UnitOfMeasure } from '@/generated/prisma/client';

export type CellView = {
  code: string;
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
};

export function toCellView(
  code: string,
  capacity: number,
  units: { qty: number; variantId: number; uom: UnitOfMeasure }[],
): CellView {
  const qty = units.reduce((sum, u) => sum + u.qty, 0);
  return {
    code,
    ...parseCellCode(code),
    capacity,
    qty,
    pct: capacity > 0 ? Math.round((qty / capacity) * 100) : 0,
    items: new Set(units.map((u) => u.variantId)).size,
    uom: units[0]?.uom ?? null,
    status: fillStatus(qty, capacity),
    step: fillStep(qty, capacity),
  };
}

export async function loadCells(): Promise<(CellView & { id: number })[]> {
  const cells = await prisma.cell.findMany({
    orderBy: { code: 'asc' },
    select: {
      id: true,
      code: true,
      capacity: true,
      units: {
        where: { qty: { gt: 0 } },
        select: {
          qty: true,
          variantId: true,
          variant: { select: { product: { select: { uom: true } } } },
        },
      },
    },
  });

  return cells.map((c) => ({
    id: c.id,
    ...toCellView(
      c.code,
      c.capacity,
      c.units.map((u) => ({ qty: u.qty, variantId: u.variantId, uom: u.variant.product.uom })),
    ),
  }));
}
