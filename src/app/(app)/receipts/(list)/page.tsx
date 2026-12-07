import { userCan } from '@/lib/auth';
import { localName } from '@/lib/localized';
import Link from 'next/link';
import { Pagination } from '@/components/Pagination';
import { PackagePlus, SearchX } from 'lucide-react';
import { EmptyState } from '@/components/EmptyState';
import { z } from 'zod';
import { getScope } from '@/lib/warehouses';
import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import { prisma } from '@/lib/prisma';
import { ReceiptStatus } from '@/generated/prisma/enums';
import { Prisma } from '@/generated/prisma/client';
import { centsToNumber, toBaseCents, toCents } from '@/lib/money';
import { FilterBar } from '@/components/FilterBar';
import { ReceiptsTable, receiptRowSelect } from '../ReceiptsTable';
import { PageHelp } from '@/components/help/PageHelp';

const PAGE_SIZE = 20;
const isoDate = z.iso.date().optional().catch(undefined);

const FiltersSchema = z.object({
  wh: z.string().max(20).optional().catch(undefined),
  q: z.string().trim().max(60).optional().catch(undefined),
  pay: z.enum(['UNPAID', 'PARTLY_PAID', 'PAID']).optional().catch(undefined),
  supplier: z.coerce.number().int().positive().optional().catch(undefined),
  status: z.enum(ReceiptStatus).optional().catch(undefined),
  from: isoDate,
  to: isoDate,
  page: z.coerce.number().int().min(1).default(1).catch(1),
});

export default async function ReceiptsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const f = FiltersSchema.parse(await searchParams);
  const scope = await getScope();
  // The sidebar's warehouse, or with "all warehouses" the one picked in the filter.
  const warehouse = scope.current ?? scope.warehouses.find((w) => w.code === f.wh);
  // Payment status is a sum over payments: the matching posted receipts, found in SQL.
  const payIds = f.pay
    ? (
        await prisma.$queryRaw<{ id: number }[]>`
          SELECT r.id FROM "Receipt" r
          LEFT JOIN "Payment" p ON p."receiptId" = r.id
          WHERE r.status = 'POSTED'
          GROUP BY r.id
          HAVING ${
            f.pay === 'UNPAID'
              ? Prisma.sql`COALESCE(SUM(p.amount), 0) <= 0`
              : f.pay === 'PAID'
                ? Prisma.sql`COALESCE(SUM(p.amount), 0) >= MAX(r."docTotal")`
                : Prisma.sql`COALESCE(SUM(p.amount), 0) > 0 AND COALESCE(SUM(p.amount), 0) < MAX(r."docTotal")`
          }`
      ).map((r) => r.id)
    : undefined;
  const where: Prisma.ReceiptWhereInput = {
    warehouseId: warehouse?.id,
    supplierId: f.supplier,
    status: f.pay ? 'POSTED' : f.status,
    ...(payIds && { id: { in: payIds } }),
    // Supplier's document number, or a product (SKU or name) or lot on any line.
    ...(f.q && {
      OR: [
        { number: { contains: f.q, mode: 'insensitive' } },
        {
          lines: {
            some: {
              OR: [
                { lotNumber: { contains: f.q, mode: 'insensitive' } },
                {
                  variant: {
                    product: {
                      OR: [
                        { sku: { contains: f.q, mode: 'insensitive' } },
                        { name: { contains: f.q, mode: 'insensitive' } },
                        { nameUk: { contains: f.q, mode: 'insensitive' } },
                      ],
                    },
                  },
                },
              ],
            },
          },
        },
      ],
    }),
    date: {
      ...(f.from && { gte: new Date(`${f.from}T00:00:00Z`) }),
      ...(f.to && { lte: new Date(`${f.to}T00:00:00Z`) }),
    },
  };

  const showsPosted = !f.status || f.status === 'POSTED';
  const canEnter = await userCan('receipts');
  const [t, tf, tst, tpay, format, suppliers, total, receipts, posted] = await Promise.all([
    getTranslations('Receipts'),
    getTranslations('Filters'),
    getTranslations('Status'),
    getTranslations('Payments.status'),
    getFormatter(),
    prisma.supplier
      .findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true, nameUk: true } })
      .then(async (rows) => {
        const locale = await getLocale();
        return rows.map((s) => ({ id: s.id, name: localName(s, locale) }));
      }),
    prisma.receipt.count({ where }),
    prisma.receipt.findMany({
      where,
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
      skip: (f.page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: receiptRowSelect,
    }),
    // Posted total in UAH across all matching receipts (not just this page);
    // only when the status filter lets posted receipts through.
    showsPosted
      ? prisma.receipt.findMany({
          where: { ...where, status: 'POSTED' },
          select: { docTotal: true, exchangeRate: true },
        })
      : Promise.resolve([]),
  ]);

  const postedBase = posted.reduce(
    (sum, r) => sum + toBaseCents(toCents(r.docTotal), r.exchangeRate),
    0n,
  );
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pageHref = (page: number) => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...f, page })) if (v) sp.set(k, String(v));
    return `/receipts?${sp.toString()}`;
  };

  return (
    <div className="container space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold">{t('title')}</h1>
          <p className="text-sm text-muted-foreground">
            {showsPosted
              ? t('summary', {
                  count: total,
                  total: format.number(centsToNumber(postedBase), {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  }),
                })
              : t('summaryCount', { count: total })}
          </p>
        </div>
        {canEnter && (
          <Link
            href="/receipts/new"
            className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            {t('new')}
          </Link>
        )}
      </div>
      <PageHelp page="receipts" />

      <FilterBar
        fields={[
          {
            kind: 'search',
            param: 'q',
            label: tf('search'),
            placeholder: t('searchPlaceholder'),
          },
          ...(scope.current
            ? []
            : [
                {
                  kind: 'select' as const,
                  param: 'wh',
                  label: t('filterWarehouse'),
                  allLabel: t('all'),
                  options: scope.warehouses.map((w) => ({ value: w.code, label: w.name })),
                },
              ]),
          {
            kind: 'select',
            param: 'supplier',
            label: t('filterSupplier'),
            allLabel: t('all'),
            options: suppliers.map((s) => ({ value: String(s.id), label: s.name })),
          },
          {
            kind: 'select',
            param: 'status',
            label: t('filterStatus'),
            allLabel: t('all'),
            options: Object.values(ReceiptStatus).map((s) => ({ value: s, label: tst(s) })),
          },
          {
            kind: 'select',
            param: 'pay',
            label: t('filterPayment'),
            allLabel: t('all'),
            options: (['UNPAID', 'PARTLY_PAID', 'PAID'] as const).map((s) => ({
              value: s,
              label: tpay(s),
            })),
          },
          { kind: 'date', param: 'from', label: t('filterFrom') },
          { kind: 'date', param: 'to', label: t('filterTo') },
        ]}
      />

      {receipts.length === 0 ? (
        f.wh || f.q || f.pay || f.supplier || f.status || f.from || f.to ? (
          <EmptyState
            icon={SearchX}
            title={t('empty')}
            action={{ href: '/receipts', label: t('clearFilters') }}
          />
        ) : (
          <EmptyState
            icon={PackagePlus}
            title={t('emptyNone')}
            text={t('emptyNoneText')}
            action={{ href: '/receipts/new', label: t('new') }}
          />
        )
      ) : (
        <div className="panel">
          <ReceiptsTable receipts={receipts} />
        </div>
      )}

      <Pagination
        page={f.page}
        totalPages={totalPages}
        href={pageHref}
        info={totalPages > 1 && t('pageInfo', { page: f.page, totalPages })}
      />
    </div>
  );
}
