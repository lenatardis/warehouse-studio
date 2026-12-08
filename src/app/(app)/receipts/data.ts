import 'server-only';
import { prisma } from '@/lib/prisma';
import { Currency } from '@/generated/prisma/enums';
import type { Storage, UnitOfMeasure } from '@/generated/prisma/enums';
import { formatAttributes } from '@/lib/variants';
import { isoDate, today } from '@/lib/lots';
import { registrationState } from '@/lib/register/checks';
import { localName, NAMES } from '@/lib/localized';

export type EditorOptions = {
  warehouses: { id: number; name: string }[];
  suppliers: { id: number; name: string; currency: Currency | null }[];
  products: {
    sku: string;
    name: string;
    uom: UnitOfMeasure;
    storage: Storage;
    /** `label` in the visitor's language; `csvLabel` in English, as CSV files spell it. */
    variants: {
      id: number;
      label: string;
      csvLabel: string;
      /** From the State Register of Medicines, when the variant is linked. */
      shelfLifeMonths: number | null;
      shelfLifeText: string | null;
      /** The registration ended or was withdrawn on this day (`YYYY-MM-DD`), else null. */
      registrationEnded: string | null;
    }[];
  }[];
  /** `used` = stock already in the cell (drafts don't count: they haven't moved anything). */
  cells: {
    id: number;
    code: string;
    warehouseId: number;
    capacity: number;
    storage: Storage;
    used: number;
  }[];
  /** Known lots per variant (number → expiry `YYYY-MM-DD`), to fill in the expiry date. */
  lots: Record<number, Record<string, string>>;
  /** Last exchange rate used per foreign currency, to prefill new documents. */
  lastRates: Partial<Record<Currency, string>>;
};

export async function loadEditorOptions(locale = 'en'): Promise<EditorOptions> {
  const [warehouses, suppliers, products, cells, used, rates, lots] = await Promise.all([
    prisma.warehouse.findMany({ orderBy: { id: 'asc' }, select: { id: true, ...NAMES } }),
    prisma.supplier.findMany({
      orderBy: { name: 'asc' },
      select: {
        id: true,
        ...NAMES,
        receipts: { orderBy: { date: 'desc' }, take: 1, select: { currency: true } },
      },
    }),
    prisma.product.findMany({
      orderBy: { sku: 'asc' },
      select: {
        sku: true,
        ...NAMES,
        uom: true,
        storage: true,
        variants: {
          orderBy: { id: 'asc' },
          select: {
            id: true,
            attributes: true,
            register: {
              select: {
                shelfLifeMonths: true,
                shelfLifeText: true,
                validUntil: true,
                terminatedOn: true,
              },
            },
          },
        },
      },
    }),
    prisma.cell.findMany({
      orderBy: [{ warehouseId: 'asc' }, { code: 'asc' }],
      select: { id: true, code: true, warehouseId: true, capacity: true, storage: true },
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
    prisma.lot.findMany({ select: { variantId: true, number: true, expiresAt: true } }),
  ]);

  const lotsByVariant: EditorOptions['lots'] = {};
  for (const l of lots)
    (lotsByVariant[l.variantId] ??= {})[l.number] = l.expiresAt.toISOString().slice(0, 10);

  const usedByCell = new Map(used.map((u) => [u.cellId, u._sum.qty ?? 0]));
  return {
    warehouses: warehouses.map((w) => ({ id: w.id, name: localName(w, locale) })),
    suppliers: suppliers.map((s) => ({
      id: s.id,
      name: localName(s, locale),
      currency: s.receipts[0]?.currency ?? null,
    })),
    products: products.map((p) => ({
      sku: p.sku,
      name: localName(p, locale),
      uom: p.uom,
      storage: p.storage,
      variants: p.variants.map((v) => ({
        id: v.id,
        label: formatAttributes(v.attributes, locale),
        csvLabel: formatAttributes(v.attributes),
        shelfLifeMonths: v.register?.shelfLifeMonths ?? null,
        shelfLifeText: v.register?.shelfLifeText ?? null,
        registrationEnded: registrationEnded(v.register),
      })),
    })),
    cells: cells.map((c) => ({ ...c, used: usedByCell.get(c.id) ?? 0 })),
    lots: lotsByVariant,
    lastRates: Object.fromEntries(
      rates.filter((r) => r !== null).map((r) => [r.currency, r.exchangeRate.toString()]),
    ),
  };
}

/** Today's date in Kyiv as YYYY-MM-DD (the default for a new document). */
export const todayInKyiv = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv' }).format(new Date());

/** The day a registration stopped being valid (ended or withdrawn), if it has. */
function registrationEnded(
  r: { validUntil: Date | null; terminatedOn: Date | null } | null,
): string | null {
  if (!r) return null;
  const now = isoDate(today());
  const entry = {
    validUntil: r.validUntil && isoDate(r.validUntil),
    terminatedOn: r.terminatedOn && isoDate(r.terminatedOn),
  };
  const state = registrationState(entry, now);
  return state === 'terminated' ? entry.terminatedOn : state === 'ended' ? entry.validUntil : null;
}
