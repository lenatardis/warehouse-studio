import 'server-only';
import { prisma } from '@/lib/prisma';
import { Currency } from '@/generated/prisma/enums';
import type { UnitOfMeasure } from '@/generated/prisma/enums';
import { formatAttributes } from '@/lib/variants';

export type EditorOptions = {
  suppliers: { id: number; name: string; currency: Currency | null }[];
  products: {
    sku: string;
    name: string;
    uom: UnitOfMeasure;
    variants: { id: number; label: string }[];
  }[];
  /** `used` = stock already in the cell (drafts don't count: they haven't moved anything). */
  cells: { id: number; code: string; capacity: number; used: number }[];
  /** Last exchange rate used per foreign currency, to prefill new documents. */
  lastRates: Partial<Record<Currency, string>>;
};

export async function loadEditorOptions(): Promise<EditorOptions> {
  const [suppliers, products, cells, used, rates] = await Promise.all([
    prisma.supplier.findMany({
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        receipts: { orderBy: { date: 'desc' }, take: 1, select: { currency: true } },
      },
    }),
    prisma.product.findMany({
      orderBy: { sku: 'asc' },
      select: {
        sku: true,
        name: true,
        uom: true,
        variants: { orderBy: { id: 'asc' }, select: { id: true, attributes: true } },
      },
    }),
    prisma.cell.findMany({
      orderBy: { code: 'asc' },
      select: { id: true, code: true, capacity: true },
    }),
    prisma.unit.groupBy({ by: ['cellId'], _sum: { qty: true } }),
    Promise.all(
      Object.values(Currency)
        .filter((c) => c !== 'UAH')
        .map((currency) =>
          prisma.receipt.findFirst({
            where: { currency },
            orderBy: [{ date: 'desc' }, { id: 'desc' }],
            select: { currency: true, exchangeRate: true },
          }),
        ),
    ),
  ]);

  const usedByCell = new Map(used.map((u) => [u.cellId, u._sum.qty ?? 0]));
  return {
    suppliers: suppliers.map((s) => ({
      id: s.id,
      name: s.name,
      currency: s.receipts[0]?.currency ?? null,
    })),
    products: products.map((p) => ({
      sku: p.sku,
      name: p.name,
      uom: p.uom,
      variants: p.variants.map((v) => ({ id: v.id, label: formatAttributes(v.attributes) })),
    })),
    cells: cells.map((c) => ({ ...c, used: usedByCell.get(c.id) ?? 0 })),
    lastRates: Object.fromEntries(
      rates.filter((r) => r !== null).map((r) => [r.currency, r.exchangeRate.toString()]),
    ),
  };
}

/** Today's date in Kyiv as YYYY-MM-DD (the default for a new document). */
export const todayInKyiv = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv' }).format(new Date());
