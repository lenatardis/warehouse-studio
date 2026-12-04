import 'server-only';
import { outstanding } from '@/lib/payables';
import { prisma } from '@/lib/prisma';
import { averageFill, parseCellCode } from '@/lib/cells';
import { TIME_ZONE } from '@/lib/dates';
import { loadCells } from '@/app/(app)/cells/data';
import { Prisma, type MovementReason, type UnitOfMeasure } from '@/generated/prisma/client';
import type { Scope } from '@/lib/warehouses';
import { EXPIRING_SOON_DAYS, today } from '@/lib/lots';

/** A variant with less than this in stock (in its own unit) counts as low. */
export const LOW_STOCK = 20;
/** How many weeks the activity chart shows, the current one included. */
export const ACTIVITY_WEEKS = 12;

export type WeekActivity = {
  /** Monday of the week, YYYY-MM-DD (Kyiv calendar). */
  week: string;
  received: number;
  picked: number;
  /** Moves count once, not once per half. */
  moved: number;
  adjusted: number;
  reversed: number;
  /** Transfer lines shipped or received. */
  transferred: number;
  total: number;
};

export type LowStockItem = {
  variantId: number;
  productId: number;
  sku: string;
  name: string;
  nameUk: string | null;
  uom: UnitOfMeasure;
  attributes: unknown;
  qty: number;
};

export type ExpiringItem = {
  unitId: number;
  productId: number;
  sku: string;
  name: string;
  nameUk: string | null;
  uom: UnitOfMeasure;
  attributes: unknown;
  lotId: number;
  lot: string;
  expiresAt: Date;
  cell: string;
  warehouse: string;
  qty: number;
};

type MovementRow = {
  id: number;
  batchId: string | null;
  delta: number;
  reason: MovementReason;
  createdAt: Date;
  receipt: { id: number; number: string } | null;
  unit: {
    cell: { code: string; warehouse: { code: string } } | null;
    variant: {
      attributes: unknown;
      product: { id: number; sku: string; name: string; nameUk: string | null; uom: UnitOfMeasure };
    };
  };
};

/** One line of the "latest" list: a move's two halves become one line, from → to. */
export type Operation = Omit<MovementRow, 'unit' | 'batchId'> & {
  variant: MovementRow['unit']['variant'];
  cell: string | null;
  /** For a move: the cell the stock went to (`cell` is where it came from). */
  toCell: string | null;
  warehouse: string | null;
};

function toOperations(rows: MovementRow[]): Operation[] {
  const ops: Operation[] = [];
  const seen = new Set<string>();
  for (const m of rows) {
    const base = {
      id: m.id,
      delta: m.delta,
      reason: m.reason,
      createdAt: m.createdAt,
      receipt: m.receipt,
      variant: m.unit.variant,
      cell: m.unit.cell?.code ?? null,
      toCell: null,
      warehouse: m.unit.cell?.warehouse.code ?? null,
    };
    if (m.reason !== 'MOVE' || !m.batchId) {
      ops.push(base);
      continue;
    }
    if (seen.has(m.batchId)) continue;
    seen.add(m.batchId);
    const halves = rows.filter((r) => r.batchId === m.batchId);
    const from = halves.find((r) => r.delta < 0);
    const to = halves.find((r) => r.delta > 0);
    ops.push({
      ...base,
      delta: Math.abs(m.delta),
      cell: from?.unit.cell?.code ?? null,
      toCell: to?.unit.cell?.code ?? null,
    });
  }
  return ops;
}

export async function loadDashboard(scope: Scope) {
  const warehouseId = scope.current?.id;
  // SQL condition on a cell alias `c`: in the current warehouse (nothing for "all").
  const inScope = warehouseId ? Prisma.sql`AND c."warehouseId" = ${warehouseId}` : Prisma.empty;
  const now = today();
  const soonUntil = new Date(now.getTime() + EXPIRING_SOON_DAYS * 24 * 3600 * 1000);
  const [
    cells,
    products,
    variants,
    drafts,
    unpaid,
    stockByUom,
    lowStock,
    activity,
    expiring,
    expiryCounts,
    latest,
    transit,
    perWarehouse,
  ] = await Promise.all([
    loadCells(warehouseId),
    prisma.product.count(),
    prisma.variant.count(),
    prisma.receipt.count({ where: { status: 'DRAFT', warehouseId } }),
    prisma.receipt.findMany({
      where: { status: 'POSTED' },
      select: {
        currency: true,
        docTotal: true,
        exchangeRate: true,
        payments: { select: { amount: true } },
      },
    }),
    prisma.$queryRaw<{ uom: UnitOfMeasure; qty: number }[]>`
        SELECT p.uom, COALESCE(SUM(u.qty), 0)::int AS qty
        FROM "Unit" u
        JOIN "Cell" c ON c.id = u."cellId"
        JOIN "Variant" v ON v.id = u."variantId"
        JOIN "Product" p ON p.id = v."productId"
        WHERE true ${inScope}
        GROUP BY p.uom
        ORDER BY p.uom`,
    prisma.$queryRaw<(LowStockItem & { matches: number })[]>`
        SELECT v.id AS "variantId", p.id AS "productId", p.sku, p.name, p."nameUk", p.uom, v.attributes,
               COALESCE(SUM(u.qty), 0)::int AS qty,
               (COUNT(*) OVER ())::int AS matches
        FROM "Variant" v
        JOIN "Product" p ON p.id = v."productId"
        LEFT JOIN ("Unit" u JOIN "Cell" c ON c.id = u."cellId" ${inScope})
          ON u."variantId" = v.id
        GROUP BY v.id, p.id
        HAVING COALESCE(SUM(u.qty), 0) < ${LOW_STOCK}
        ORDER BY qty, p.sku, v.id
        LIMIT 8`,
    // createdAt is stored as UTC without a zone: convert to Kyiv time before
    // cutting it into weeks, so a Monday 01:00 move lands in the right week.
    prisma.$queryRaw<(Omit<WeekActivity, 'week' | 'total'> & { week: Date })[]>`
        WITH weeks AS (
          SELECT generate_series(
                   date_trunc('week', now() AT TIME ZONE ${TIME_ZONE}) - ${ACTIVITY_WEEKS - 1} * interval '1 week',
                   date_trunc('week', now() AT TIME ZONE ${TIME_ZONE}),
                   interval '1 week'
                 )::date AS week
        )
        SELECT w.week,
               COUNT(m.id) FILTER (WHERE m.reason = 'RECEIPT')::int AS received,
               COUNT(m.id) FILTER (WHERE m.reason = 'PICK')::int AS picked,
               COUNT(m.id) FILTER (WHERE m.reason = 'MOVE' AND m.delta > 0)::int AS moved,
               COUNT(m.id) FILTER (WHERE m.reason = 'ADJUST')::int AS adjusted,
               COUNT(m.id) FILTER (WHERE m.reason = 'RECEIPT_REVERSAL')::int AS reversed,
               COUNT(m.id) FILTER (WHERE m.reason IN ('TRANSFER_OUT', 'TRANSFER_IN'))::int AS transferred
        FROM weeks w
        LEFT JOIN ("Movement" m
                   JOIN "Unit" mu ON mu.id = m."unitId"
                   JOIN "Cell" c ON c.id = mu."cellId" ${inScope})
          ON date_trunc('week', (m."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${TIME_ZONE})::date = w.week
        GROUP BY w.week
        ORDER BY w.week`,
    // Stock that has expired or expires soon, the earliest first: what to
    // sell first, return to the supplier, or move to quarantine.
    prisma.$queryRaw<ExpiringItem[]>`
        SELECT u.id AS "unitId", p.id AS "productId", p.sku, p.name, p."nameUk", p.uom, v.attributes,
               l.id AS "lotId", l.number AS lot, l."expiresAt", c.code AS cell, w.code AS warehouse, u.qty
        FROM "Unit" u
        JOIN "Lot" l ON l.id = u."lotId"
        JOIN "Variant" v ON v.id = u."variantId"
        JOIN "Product" p ON p.id = v."productId"
        JOIN "Cell" c ON c.id = u."cellId"
        JOIN "Warehouse" w ON w.id = c."warehouseId"
        WHERE u.qty > 0 AND l."expiresAt" <= ${soonUntil}::date ${inScope}
        ORDER BY l."expiresAt", p.sku, c.code
        LIMIT 10`,
    prisma.$queryRaw<{ expired: number; soon: number; rows: number }[]>`
        SELECT COUNT(*)::int AS rows,
               COUNT(DISTINCT l.id) FILTER (WHERE l."expiresAt" < ${now}::date)::int AS expired,
               COUNT(DISTINCT l.id) FILTER (WHERE l."expiresAt" >= ${now}::date)::int AS soon
        FROM "Unit" u JOIN "Lot" l ON l.id = u."lotId" JOIN "Cell" c ON c.id = u."cellId"
        WHERE u.qty > 0 AND l."expiresAt" <= ${soonUntil}::date ${inScope}`,
    prisma.movement.findMany({
      where: { unit: { cell: { warehouseId } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      // Enough rows for 8 operations even when they're all moves (2 rows each).
      take: 16,
      select: {
        id: true,
        batchId: true,
        delta: true,
        reason: true,
        createdAt: true,
        receipt: { select: { id: true, number: true } },
        unit: {
          select: {
            cell: { select: { code: true, warehouse: { select: { code: true } } } },
            variant: {
              select: {
                attributes: true,
                product: { select: { id: true, sku: true, name: true, nameUk: true, uom: true } },
              },
            },
          },
        },
      },
    }),
    // Shipped, not yet received: going to or coming from this warehouse.
    prisma.transferLine.aggregate({
      where: {
        transfer: {
          status: 'SHIPPED',
          ...(warehouseId && {
            OR: [{ fromWarehouseId: warehouseId }, { toWarehouseId: warehouseId }],
          }),
        },
      },
      _sum: { qty: true },
      _count: { transferId: true },
    }),
    // Stock and expired lots per warehouse, for the "all warehouses" breakdown.
    prisma.$queryRaw<{ warehouseId: number; uom: UnitOfMeasure; qty: number; expired: number }[]>`
        SELECT c."warehouseId", p.uom, COALESCE(SUM(u.qty), 0)::int AS qty,
               COUNT(DISTINCT l.id) FILTER (WHERE l."expiresAt" < ${now}::date)::int AS expired
        FROM "Unit" u
        JOIN "Cell" c ON c.id = u."cellId"
        JOIN "Lot" l ON l.id = u."lotId"
        JOIN "Variant" v ON v.id = u."variantId"
        JOIN "Product" p ON p.id = v."productId"
        WHERE u.qty > 0
        GROUP BY c."warehouseId", p.uom`,
  ]);

  // Aisles per warehouse, in warehouse order (aisle letters repeat across warehouses).
  const keys = [...new Set(cells.map((c) => `${c.warehouse}/${parseCellCode(c.code).aisle}`))];
  const aisles = keys.map((key) => {
    const [warehouse = '', aisle = ''] = key.split('/');
    const inAisle = cells.filter((c) => c.warehouse === warehouse && c.aisle === aisle);
    return {
      key,
      warehouse,
      aisle,
      cells: inAisle.length,
      fill: averageFill(inAisle),
      nearlyFull: inAisle.filter((c) => c.status === 'nearlyFull' || c.status === 'full').length,
    };
  });

  return {
    fill: averageFill(cells),
    cells: cells.length,
    nearlyFull: cells.filter((c) => c.status === 'nearlyFull' || c.status === 'full').length,
    emptyCells: cells.filter((c) => c.status === 'empty').length,
    aisles,
    products,
    variants,
    drafts,
    owedBaseCents: outstanding(unpaid).baseCents,
    stock: stockByUom,
    lowStock: lowStock.map((v): LowStockItem => ({
      variantId: v.variantId,
      productId: v.productId,
      sku: v.sku,
      name: v.name,
      nameUk: v.nameUk,
      uom: v.uom,
      attributes: v.attributes,
      qty: v.qty,
    })),
    lowStockCount: lowStock[0]?.matches ?? 0,
    activity: activity.map((w) => ({
      ...w,
      week: w.week.toISOString().slice(0, 10),
      total: w.received + w.picked + w.moved + w.adjusted + w.reversed + w.transferred,
    })) satisfies WeekActivity[],
    latest: toOperations(latest).slice(0, 8),
    expiring,
    expiredCount: expiryCounts[0]?.expired ?? 0,
    soonCount: expiryCounts[0]?.soon ?? 0,
    /** Stock records (lot × cell) in the expiry list, of which `expiring` shows the first 10. */
    expiringRows: expiryCounts[0]?.rows ?? 0,
    inTransit: { qty: transit._sum.qty ?? 0, lines: transit._count.transferId },
    shipped: await prisma.transfer.count({
      where: {
        status: 'SHIPPED',
        ...(warehouseId && {
          OR: [{ fromWarehouseId: warehouseId }, { toWarehouseId: warehouseId }],
        }),
      },
    }),
    /** One row per warehouse (shown when looking at all of them). */
    warehouses: scope.warehouses.map((w) => {
      const own = cells.filter((c) => c.warehouse === w.code);
      const rows = perWarehouse.filter((r) => r.warehouseId === w.id);
      return {
        ...w,
        cells: own.length,
        fill: averageFill(own),
        stock: rows.map((r) => ({ uom: r.uom, qty: r.qty })),
        expired: rows.reduce((s, r) => s + r.expired, 0),
      };
    }),
  };
}

export type Dashboard = Awaited<ReturnType<typeof loadDashboard>>;
