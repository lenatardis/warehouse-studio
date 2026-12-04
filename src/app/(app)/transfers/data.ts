import 'server-only';
import { prisma } from '@/lib/prisma';
import { isoDate, today } from '@/lib/lots';
import { formatAttributes } from '@/lib/variants';
import { localName, NAMES } from '@/lib/localized';
import type { Storage, UnitOfMeasure } from '@/generated/prisma/enums';

export type StockOption = {
  /** `${lotId}/${cellId}` */
  key: string;
  lotId: number;
  cellId: number;
  warehouseId: number;
  sku: string;
  variant: string;
  lot: string;
  /** YYYY-MM-DD */
  expiresAt: string;
  cell: string;
  qty: number;
  uom: UnitOfMeasure;
};

export type TransferOptions = {
  warehouses: { id: number; code: string; name: string }[];
  /** What can be shipped: stock in a cell, not expired, earliest expiry first per product. */
  stock: StockOption[];
};

export async function loadTransferOptions(locale = 'en'): Promise<TransferOptions> {
  const [warehouseRows, units] = await Promise.all([
    prisma.warehouse.findMany({
      orderBy: { id: 'asc' },
      select: { id: true, code: true, ...NAMES },
    }),
    prisma.unit.findMany({
      where: { qty: { gt: 0 }, cellId: { not: null }, lot: { expiresAt: { gte: today() } } },
      orderBy: [
        { variant: { product: { sku: 'asc' } } },
        { variantId: 'asc' },
        { lot: { expiresAt: 'asc' } },
      ],
      select: {
        qty: true,
        lotId: true,
        cell: { select: { id: true, code: true, warehouseId: true } },
        lot: { select: { number: true, expiresAt: true } },
        variant: {
          select: { attributes: true, product: { select: { sku: true, ...NAMES, uom: true } } },
        },
      },
    }),
  ]);
  return {
    warehouses: warehouseRows.map((w) => ({ id: w.id, code: w.code, name: localName(w, locale) })),
    stock: units.flatMap((u) =>
      u.cell
        ? [
            {
              key: `${u.lotId}/${u.cell.id}`,
              lotId: u.lotId,
              cellId: u.cell.id,
              warehouseId: u.cell.warehouseId,
              sku: `${u.variant.product.sku} ${localName(u.variant.product, locale)}`,
              variant: formatAttributes(u.variant.attributes, locale),
              lot: u.lot.number,
              expiresAt: isoDate(u.lot.expiresAt),
              cell: u.cell.code,
              qty: u.qty,
              uom: u.variant.product.uom,
            },
          ]
        : [],
    ),
  };
}

export type DestinationCell = {
  id: number;
  code: string;
  storage: Storage;
  free: number;
  /** Lot ids already stored in this cell, to suggest putting a lot next to itself. */
  lots: number[];
  variants: number[];
};

/** Cells of the destination warehouse with their free room, for receiving. */
export async function loadDestinationCells(warehouseId: number): Promise<DestinationCell[]> {
  const cells = await prisma.cell.findMany({
    where: { warehouseId },
    orderBy: { code: 'asc' },
    select: {
      id: true,
      code: true,
      storage: true,
      capacity: true,
      units: { where: { qty: { gt: 0 } }, select: { qty: true, lotId: true, variantId: true } },
    },
  });
  return cells.map((c) => ({
    id: c.id,
    code: c.code,
    storage: c.storage,
    free: c.capacity - c.units.reduce((s, u) => s + u.qty, 0),
    lots: c.units.map((u) => u.lotId),
    variants: c.units.map((u) => u.variantId),
  }));
}
