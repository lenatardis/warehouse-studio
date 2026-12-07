/**
 * What the warehouse assistant can look up. Every tool is READ-ONLY (Prisma
 * reads, never writes), validates its arguments with zod (the model's output
 * is untrusted input), returns a small capped result, and builds page links
 * itself, so a link or navigation can only ever point at a real app page.
 * Free-text fields people type (notes, comments, contacts) are left out, so
 * nothing a visitor wrote can be read back to the model as instructions.
 */
import 'server-only';
import { z } from 'zod';
import type { FunctionDeclaration } from '@google/genai';
import { prisma } from '@/lib/prisma';
import { localName } from '@/lib/localized';
import { formatAttributes } from '@/lib/variants';
import { cellHref } from '@/lib/cells';
import { expiryStatus, isoDate, today } from '@/lib/lots';
import { outstanding } from '@/lib/payables';
import { centsToString } from '@/lib/money';
import type { Scope } from '@/lib/warehouses';
import { loadDashboard } from '@/app/(app)/(home)/_dashboard/data';
import { bestMatches } from './match';
import { searchHelp } from './help-index';
import { geminiEmbedder } from './gemini';

export type Link = { label: string; href: string };

export type ToolContext = {
  locale: string;
  scope: Scope;
  /** Links found while answering, shown under the answer (deduplicated, capped). */
  links: Link[];
  /** A page to open, set only by open_page. */
  navigate: string | null;
};

const text = (max: number) => z.string().trim().min(1).max(max);
const warehouseCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2,10}$/)
  .optional();
const cellCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]-\d{2}-\d{2}$/);

/** Units in the visitor's language, so the model repeats the right word. */
const unitName = (uom: string, locale: string) =>
  uom === 'PCS' ? (locale === 'uk' ? 'шт.' : 'pcs') : locale === 'uk' ? 'уп.' : 'packs';

/**
 * One stock record as a finished line in the visitor's language. The model
 * copies these whole, so a lot number can't end up next to another lot's date.
 */
function stockLine(
  ctx: ToolContext,
  u: { qty: number; uom: string; lot: string; expiresAt: Date; where: string | null },
) {
  const status = expiryStatus(u.expiresAt);
  const uk = ctx.locale === 'uk';
  const where = u.where ?? (uk ? 'у дорозі між складами' : 'in transit between warehouses');
  const flag =
    status === 'expired'
      ? uk
        ? ' (ПРОСТРОЧЕНО)'
        : ' (EXPIRED)'
      : status === 'soon'
        ? uk
          ? ' (скоро спливає)'
          : ' (expiring soon)'
        : '';
  return uk
    ? `${where}: ${u.qty} ${unitName(u.uom, ctx.locale)}, серія ${u.lot}, придатний до ${isoDate(u.expiresAt)}${flag}`
    : `${where}: ${u.qty} ${unitName(u.uom, ctx.locale)}, lot ${u.lot}, expires ${isoDate(u.expiresAt)}${flag}`;
}

const addLink = (ctx: ToolContext, label: string, href: string) => {
  if (ctx.links.length < 8 && !ctx.links.some((l) => l.href === href)) {
    ctx.links.push({ label, href });
  }
  return href;
};

/** The warehouse a tool is about: the one named, else the one shown in the app. */
function pickWarehouse(ctx: ToolContext, code: string | undefined) {
  if (code) return ctx.scope.warehouses.find((w) => w.code === code) ?? null;
  return ctx.scope.current;
}

const warehouseList = (ctx: ToolContext) =>
  ctx.scope.warehouses.map((w) => ({ code: w.code, name: w.name, city: w.city }));

// ---------------------------------------------------------------------------

async function searchProducts(args: unknown, ctx: ToolContext) {
  const { query } = z.object({ query: text(80) }).parse(args);
  const products = await prisma.product.findMany({
    select: {
      id: true,
      sku: true,
      name: true,
      nameUk: true,
      category: true,
      rx: true,
      storage: true,
      uom: true,
    },
  });
  const found = bestMatches(query, products, (p) => [p.name, p.nameUk, p.sku], 5);
  if (found.length === 0)
    return { found: 0, note: 'No product matches. Ask for another spelling.' };
  const stock = await prisma.unit.groupBy({
    by: ['variantId'],
    where: {
      qty: { gt: 0 },
      cellId: { not: null },
      variant: { productId: { in: found.map((p) => p.id) } },
    },
    _sum: { qty: true },
  });
  const variants = await prisma.variant.findMany({
    where: { productId: { in: found.map((p) => p.id) } },
    select: { id: true, productId: true },
  });
  return {
    found: found.length,
    products: found.map((p) => {
      const ids = new Set(variants.filter((v) => v.productId === p.id).map((v) => v.id));
      const qty = stock
        .filter((s) => ids.has(s.variantId))
        .reduce((s, x) => s + (x._sum.qty ?? 0), 0);
      return {
        productId: p.id,
        sku: p.sku,
        name: localName(p, ctx.locale),
        category: p.category,
        prescriptionOnly: p.rx,
        storage: p.storage === 'COLD' ? 'cold chain 2-8 °C' : 'room temperature',
        inStockAllWarehouses: `${qty} ${unitName(p.uom, ctx.locale)}`,
        page: addLink(ctx, `${p.sku} ${localName(p, ctx.locale)}`, `/products/${p.id}`),
      };
    }),
  };
}

async function productLocations(args: unknown, ctx: ToolContext) {
  const a = z
    .object({ productId: z.coerce.number().int().positive(), warehouse: warehouseCode })
    .parse(args);
  const wh = a.warehouse ? pickWarehouse(ctx, a.warehouse) : null;
  if (a.warehouse && !wh) return { error: 'Unknown warehouse', warehouses: warehouseList(ctx) };
  const productId = a.productId;
  const product = await prisma.product.findUnique({
    where: { id: productId },
    select: {
      id: true,
      sku: true,
      name: true,
      nameUk: true,
      uom: true,
      variants: {
        select: {
          attributes: true,
          units: {
            where: { qty: { gt: 0 }, ...(wh && { cell: { warehouseId: wh.id } }) },
            orderBy: { lot: { expiresAt: 'asc' } },
            take: 40,
            select: {
              qty: true,
              lot: { select: { id: true, number: true, expiresAt: true } },
              cell: { select: { code: true, warehouse: { select: { code: true } } } },
            },
          },
        },
      },
    },
  });
  if (!product) return { error: 'No product with this id. Search for it first.' };
  const unit = unitName(product.uom, ctx.locale);
  addLink(ctx, `${product.sku} ${localName(product, ctx.locale)}`, `/products/${product.id}`);
  return {
    product: `${product.sku} ${localName(product, ctx.locale)}`,
    warehouse: wh ? wh.code : 'all warehouses (stock in transit has no cell)',
    unit,
    variants: product.variants.map((v) => ({
      variant: formatAttributes(v.attributes, ctx.locale),
      stock: v.units.map((u) => {
        if (u.cell) {
          addLink(
            ctx,
            `${u.cell.warehouse.code} ${u.cell.code}`,
            cellHref(u.cell.warehouse.code, u.cell.code),
          );
        }
        return stockLine(ctx, {
          qty: u.qty,
          uom: product.uom,
          lot: u.lot.number,
          expiresAt: u.lot.expiresAt,
          where: u.cell ? `${u.cell.warehouse.code} ${u.cell.code}` : null,
        });
      }),
    })),
    note: 'Lots are listed earliest expiry first: pick from the first non-expired one (FEFO).',
  };
}

async function cellContents(args: unknown, ctx: ToolContext) {
  const a = z.object({ cell: cellCode, warehouse: warehouseCode }).parse(args);
  const cells = await prisma.cell.findMany({
    where: { code: a.cell, ...(a.warehouse && { warehouse: { code: a.warehouse } }) },
    select: {
      code: true,
      capacity: true,
      storage: true,
      warehouse: { select: { code: true } },
      units: {
        where: { qty: { gt: 0 } },
        take: 30,
        orderBy: { lot: { expiresAt: 'asc' } },
        select: {
          qty: true,
          lot: { select: { number: true, expiresAt: true } },
          variant: {
            select: {
              attributes: true,
              product: { select: { sku: true, name: true, nameUk: true, uom: true } },
            },
          },
        },
      },
    },
  });
  if (cells.length === 0)
    return { error: `No cell ${a.cell}${a.warehouse ? ` in ${a.warehouse}` : ''}.` };
  return {
    cells: cells.map((c) => {
      const qty = c.units.reduce((s, u) => s + u.qty, 0);
      return {
        warehouse: c.warehouse.code,
        cell: c.code,
        storage: c.storage === 'COLD' ? 'cold chain 2-8 °C' : 'room temperature',
        fill: `${Math.round((qty / c.capacity) * 100)}% (${qty} of ${c.capacity})`,
        contents: c.units.map(
          (u) =>
            `${u.variant.product.sku} ${localName(u.variant.product, ctx.locale)}, ${formatAttributes(u.variant.attributes, ctx.locale)} - ` +
            stockLine(ctx, {
              qty: u.qty,
              uom: u.variant.product.uom,
              lot: u.lot.number,
              expiresAt: u.lot.expiresAt,
              where: c.code,
            }),
        ),
        page: addLink(ctx, `${c.warehouse.code} ${c.code}`, cellHref(c.warehouse.code, c.code)),
      };
    }),
  };
}

async function searchSuppliers(args: unknown, ctx: ToolContext) {
  const { query } = z.object({ query: text(80) }).parse(args);
  const suppliers = await prisma.supplier.findMany({
    select: { id: true, name: true, nameUk: true },
  });
  const found = bestMatches(query, suppliers, (s) => [s.name, s.nameUk], 5);
  if (found.length === 0)
    return { found: 0, note: 'No supplier matches. Ask for another spelling.' };
  const receipts = await prisma.receipt.findMany({
    where: { supplierId: { in: found.map((s) => s.id) }, status: 'POSTED' },
    select: {
      supplierId: true,
      date: true,
      currency: true,
      docTotal: true,
      exchangeRate: true,
      payments: { select: { amount: true } },
    },
  });
  return {
    found: found.length,
    suppliers: found.map((s) => {
      const own = receipts.filter((r) => r.supplierId === s.id);
      const owed = outstanding(own).byCurrency;
      const last = own.reduce<Date | null>((d, r) => (!d || r.date > d ? r.date : d), null);
      return {
        supplierId: s.id,
        name: localName(s, ctx.locale),
        postedReceipts: own.length,
        lastReceipt: last ? isoDate(last) : null,
        owed: owed.size
          ? [...owed].map(([cur, cents]) => `${centsToString(cents)} ${cur}`).join(' + ')
          : 'nothing',
        page: addLink(ctx, localName(s, ctx.locale), `/suppliers/${s.id}`),
      };
    }),
  };
}

async function findLot(args: unknown, ctx: ToolContext) {
  const { number } = z.object({ number: text(40) }).parse(args);
  const lots = await prisma.lot.findMany({
    where: { number: { contains: number.replace(/\s+/g, ''), mode: 'insensitive' } },
    take: 5,
    select: {
      id: true,
      number: true,
      expiresAt: true,
      variant: {
        select: { attributes: true, product: { select: { sku: true, name: true, nameUk: true } } },
      },
      units: {
        where: { qty: { gt: 0 } },
        select: {
          qty: true,
          cell: { select: { code: true, warehouse: { select: { code: true } } } },
        },
      },
    },
  });
  if (lots.length === 0) return { found: 0 };
  return {
    lots: lots.map((l) => ({
      lot: l.number,
      expires: isoDate(l.expiresAt),
      status: expiryStatus(l.expiresAt),
      product: `${l.variant.product.sku} ${localName(l.variant.product, ctx.locale)}`,
      variant: formatAttributes(l.variant.attributes, ctx.locale),
      where: l.units.map((u) => ({
        warehouse: u.cell?.warehouse.code ?? null,
        cell: u.cell?.code ?? 'in transit',
        qty: u.qty,
      })),
      page: addLink(ctx, `${l.number}`, `/lots/${l.id}`),
    })),
  };
}

async function expiringLots(args: unknown, ctx: ToolContext) {
  const a = z
    .object({ days: z.coerce.number().int().min(0).max(730).default(90), warehouse: warehouseCode })
    .parse(args);
  const wh = pickWarehouse(ctx, a.warehouse);
  if (a.warehouse && !wh) return { error: 'Unknown warehouse', warehouses: warehouseList(ctx) };
  const until = new Date(today().getTime() + a.days * 86_400_000);
  const units = await prisma.unit.findMany({
    where: {
      qty: { gt: 0 },
      lot: { expiresAt: { lte: until } },
      cell: wh ? { warehouseId: wh.id } : { isNot: null },
    },
    orderBy: { lot: { expiresAt: 'asc' } },
    take: 20,
    select: {
      qty: true,
      lot: { select: { id: true, number: true, expiresAt: true } },
      cell: { select: { code: true, warehouse: { select: { code: true } } } },
      variant: {
        select: { product: { select: { sku: true, name: true, nameUk: true, uom: true } } },
      },
    },
  });
  return {
    warehouse: wh?.code ?? 'all warehouses',
    withinDays: a.days,
    shown: units.length,
    lots: units.map((u) => {
      addLink(ctx, u.lot.number, `/lots/${u.lot.id}`);
      return (
        `${u.variant.product.sku} ${localName(u.variant.product, ctx.locale)} - ` +
        stockLine(ctx, {
          qty: u.qty,
          uom: u.variant.product.uom,
          lot: u.lot.number,
          expiresAt: u.lot.expiresAt,
          where: u.cell ? `${u.cell.warehouse.code} ${u.cell.code}` : null,
        })
      );
    }),
  };
}

async function warehouseSummary(args: unknown, ctx: ToolContext) {
  const a = z.object({ warehouse: warehouseCode }).parse(args);
  const wh = a.warehouse ? pickWarehouse(ctx, a.warehouse) : ctx.scope.current;
  if (a.warehouse && !wh) return { error: 'Unknown warehouse', warehouses: warehouseList(ctx) };
  const d = await loadDashboard({ warehouses: ctx.scope.warehouses, current: wh });
  addLink(ctx, ctx.locale === 'uk' ? 'Огляд' : 'Dashboard', '/');
  return {
    warehouse: wh ? `${wh.code} (${wh.name})` : 'all warehouses',
    warehouses: warehouseList(ctx),
    averageCellFill: `${d.fill}%`,
    cells: d.cells,
    nearlyFullCells: d.nearlyFull,
    emptyCells: d.emptyCells,
    stock: d.stock.map((s) => `${s.qty} ${unitName(s.uom, ctx.locale)}`),
    draftReceiptsNotPostedYet: d.drafts,
    owedToSuppliersUAH: centsToString(d.owedBaseCents),
    inTransit: `${d.inTransit.qty} on ${d.shipped} transfer(s)`,
    expiredLotsInStock: d.expiredCount,
    lotsExpiringWithin90Days: d.soonCount,
    lowStock: d.lowStock.slice(0, 10).map((v) => ({
      product: `${v.sku} ${localName(v, ctx.locale)}`,
      variant: formatAttributes(v.attributes, ctx.locale),
      qty: v.qty,
    })),
  };
}

async function listDocuments(args: unknown, ctx: ToolContext) {
  const a = z
    .object({
      kind: z.enum(['receipts', 'transfers']),
      status: z.enum(['DRAFT', 'POSTED', 'CANCELLED', 'SHIPPED', 'RECEIVED']).optional(),
      supplierId: z.coerce.number().int().positive().optional(),
      number: z.string().trim().max(30).optional(),
    })
    .parse(args);
  if (a.kind === 'receipts') {
    const status =
      a.status && ['DRAFT', 'POSTED', 'CANCELLED'].includes(a.status) ? a.status : undefined;
    const rows = await prisma.receipt.findMany({
      where: {
        status: status as 'DRAFT' | 'POSTED' | 'CANCELLED' | undefined,
        supplierId: a.supplierId,
        ...(a.number && { number: { contains: a.number, mode: 'insensitive' } }),
        ...(ctx.scope.current && { warehouseId: ctx.scope.current.id }),
      },
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
      take: 10,
      select: {
        id: true,
        number: true,
        date: true,
        status: true,
        currency: true,
        docTotal: true,
        supplier: { select: { name: true, nameUk: true } },
        warehouse: { select: { code: true } },
      },
    });
    return {
      receipts: rows.map((r) => ({
        number: r.number,
        date: isoDate(r.date),
        status: r.status,
        supplier: localName(r.supplier, ctx.locale),
        warehouse: r.warehouse.code,
        total: `${r.docTotal.toFixed(2)} ${r.currency}`,
        page: addLink(ctx, r.number, `/receipts/${r.id}`),
      })),
    };
  }
  const status =
    a.status && ['DRAFT', 'SHIPPED', 'RECEIVED'].includes(a.status) ? a.status : undefined;
  const rows = await prisma.transfer.findMany({
    where: {
      status: status as 'DRAFT' | 'SHIPPED' | 'RECEIVED' | undefined,
      ...(a.number && { number: { contains: a.number, mode: 'insensitive' } }),
    },
    orderBy: { updatedAt: 'desc' },
    take: 10,
    select: {
      id: true,
      number: true,
      status: true,
      from: { select: { code: true } },
      to: { select: { code: true } },
      _count: { select: { lines: true } },
    },
  });
  return {
    transfers: rows.map((t) => ({
      number: t.number,
      status: t.status === 'SHIPPED' ? 'SHIPPED (in transit)' : t.status,
      route: `${t.from.code} → ${t.to.code}`,
      lines: t._count.lines,
      page: addLink(ctx, t.number, `/transfers/${t.id}`),
    })),
  };
}

async function helpSearch(args: unknown, ctx: ToolContext) {
  const { question } = z.object({ question: text(300) }).parse(args);
  const passages = await searchHelp(prisma, geminiEmbedder, question, ctx.locale);
  if (passages.length === 0) return { found: 0, note: 'The help texts do not cover this.' };
  return {
    passages: passages.map((p) => {
      // Link only the best passage: the next ones are context for the model.
      if (p.href && p === passages[0]) {
        addLink(ctx, p.title.replace(/^[^:]+:\s*/, ''), p.href);
      }
      return { title: p.title, text: p.text, relevance: p.score };
    }),
  };
}

const LIST_PAGES = {
  dashboard: '/',
  products: '/products',
  cellMap: '/cells',
  receipts: '/receipts',
  newReceipt: '/receipts/new',
  movements: '/movements',
  transfers: '/transfers',
  suppliers: '/suppliers',
} as const;

/** Open a page. The path is built here from ids that exist, never taken from the model. */
async function openPage(args: unknown, ctx: ToolContext) {
  const a = z
    .object({
      page: z.enum([
        ...(Object.keys(LIST_PAGES) as (keyof typeof LIST_PAGES)[]),
        'product',
        'supplier',
        'cell',
        'lot',
      ]),
      id: z.coerce.number().int().positive().optional(),
      cell: cellCode.optional(),
      warehouse: warehouseCode,
    })
    .parse(args);
  let href: string | null = null;
  if (a.page in LIST_PAGES) href = LIST_PAGES[a.page as keyof typeof LIST_PAGES];
  else if (a.page === 'product' && a.id) {
    if (await prisma.product.findUnique({ where: { id: a.id }, select: { id: true } }))
      href = `/products/${a.id}`;
  } else if (a.page === 'supplier' && a.id) {
    if (await prisma.supplier.findUnique({ where: { id: a.id }, select: { id: true } }))
      href = `/suppliers/${a.id}`;
  } else if (a.page === 'lot' && a.id) {
    if (await prisma.lot.findUnique({ where: { id: a.id }, select: { id: true } }))
      href = `/lots/${a.id}`;
  } else if (a.page === 'cell' && a.cell) {
    const cell = await prisma.cell.findFirst({
      where: { code: a.cell, ...(a.warehouse ? { warehouse: { code: a.warehouse } } : {}) },
      orderBy: { warehouseId: 'asc' },
      select: { code: true, warehouse: { select: { code: true } } },
    });
    if (cell) href = cellHref(cell.warehouse.code, cell.code);
  }
  if (!href) return { opened: false, error: 'Not found. Look the record up first to get its id.' };
  ctx.navigate = href;
  return { opened: true, page: href };
}

// ---------------------------------------------------------------------------

type Tool = {
  declaration: FunctionDeclaration;
  run: (args: unknown, ctx: ToolContext) => Promise<unknown>;
};

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: 'object',
  properties,
  required,
});
const WH = {
  type: 'string',
  description: 'Warehouse code, e.g. KYIV or LVIV. Omit for the one the user is viewing.',
};

export const TOOLS: Record<string, Tool> = {
  search_products: {
    declaration: {
      name: 'search_products',
      description:
        'Find products in the catalogue by name (English or Ukrainian, typos allowed) or SKU. Returns ids, totals and page links.',
      parametersJsonSchema: obj(
        { query: { type: 'string', description: 'Product name or SKU as the user typed it' } },
        ['query'],
      ),
    },
    run: searchProducts,
  },
  product_locations: {
    declaration: {
      name: 'product_locations',
      description:
        'Where a product is stored: cells and lots with quantity and expiry date, in one warehouse or all. Needs a productId from search_products.',
      parametersJsonSchema: obj(
        {
          productId: { type: 'integer' },
          warehouse: {
            type: 'string',
            description: 'Warehouse code (KYIV, LVIV) if the user names one; omit for all.',
          },
        },
        ['productId'],
      ),
    },
    run: productLocations,
  },
  cell_contents: {
    declaration: {
      name: 'cell_contents',
      description: 'What is in a cell (code like A-01-02), its fill level and storage condition.',
      parametersJsonSchema: obj(
        { cell: { type: 'string', description: 'Cell code, e.g. A-01-02' }, warehouse: WH },
        ['cell'],
      ),
    },
    run: cellContents,
  },
  search_suppliers: {
    declaration: {
      name: 'search_suppliers',
      description:
        'Find suppliers by name (typos allowed). Returns ids, what is owed to each, receipt counts and page links.',
      parametersJsonSchema: obj({ query: { type: 'string' } }, ['query']),
    },
    run: searchSuppliers,
  },
  find_lot: {
    declaration: {
      name: 'find_lot',
      description: 'Look up a lot (batch) by its number: product, expiry date and where it is now.',
      parametersJsonSchema: obj({ number: { type: 'string' } }, ['number']),
    },
    run: findLot,
  },
  expiring_lots: {
    declaration: {
      name: 'expiring_lots',
      description:
        'Lots in stock that are expired or expire within the given number of days, earliest first.',
      parametersJsonSchema: obj({
        days: { type: 'integer', description: 'Default 90' },
        warehouse: WH,
      }),
    },
    run: expiringLots,
  },
  warehouse_summary: {
    declaration: {
      name: 'warehouse_summary',
      description:
        'Overview of a warehouse (or all): list of warehouses, cell fill, stock, low stock, expired and expiring lots, receipts to post, money owed to suppliers, stock in transit.',
      parametersJsonSchema: obj({ warehouse: WH }),
    },
    run: warehouseSummary,
  },
  list_documents: {
    declaration: {
      name: 'list_documents',
      description:
        'Recent receipts (deliveries from suppliers) or transfers between warehouses, optionally by status, supplier or document number.',
      parametersJsonSchema: obj(
        {
          kind: { type: 'string', enum: ['receipts', 'transfers'] },
          status: { type: 'string', enum: ['DRAFT', 'POSTED', 'CANCELLED', 'SHIPPED', 'RECEIVED'] },
          supplierId: { type: 'integer' },
          number: { type: 'string' },
        },
        ['kind'],
      ),
    },
    run: listDocuments,
  },
  search_help: {
    declaration: {
      name: 'search_help',
      description:
        "Search the app's own help texts by meaning: how to do something in the app, what a rule, status or number means, why something is refused. Returns the most relevant passages.",
      parametersJsonSchema: obj(
        { question: { type: 'string', description: "The user's question, in their words" } },
        ['question'],
      ),
    },
    run: helpSearch,
  },
  open_page: {
    declaration: {
      name: 'open_page',
      description:
        'Open a page of the app for the user, when they ask to open or show one. For product/supplier/lot give the id from a search; for a cell give its code and warehouse.',
      parametersJsonSchema: obj(
        {
          page: {
            type: 'string',
            enum: [...Object.keys(LIST_PAGES), 'product', 'supplier', 'cell', 'lot'],
          },
          id: { type: 'integer' },
          cell: { type: 'string' },
          warehouse: { type: 'string' },
        },
        ['page'],
      ),
    },
    run: openPage,
  },
};

/** Run a tool the model asked for; any failure becomes a short error for the model, never a crash. */
export async function runTool(name: string, args: unknown, ctx: ToolContext): Promise<unknown> {
  const tool = Object.hasOwn(TOOLS, name) ? TOOLS[name] : undefined;
  if (!tool) return { error: `Unknown tool ${name}` };
  try {
    return await tool.run(args ?? {}, ctx);
  } catch (e) {
    if (e instanceof z.ZodError)
      return { error: 'Invalid arguments', details: e.issues.map((i) => i.message).slice(0, 3) };
    console.error('assistant tool failed', name, e);
    return { error: 'Lookup failed' };
  }
}
