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
import type { Prisma } from '@/generated/prisma/client';
import { centsToNumber, toBaseCents, toCents } from '@/lib/money';
import { ReceiptFilters } from '../ReceiptFilters';
import { ReceiptsTable, receiptRowSelect } from '../ReceiptsTable';
import { PageHelp } from '@/components/help/PageHelp';

const PAGE_SIZE = 20;
const isoDate = z.iso.date().optional().catch(undefined);

const FiltersSchema = z.object({
  wh: z.string().max(20).optional().catch(undefined),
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
  const where: Prisma.ReceiptWhereInput = {
    warehouseId: warehouse?.id,
    supplierId: f.supplier,
    status: f.status,
    date: {
      ...(f.from && { gte: new Date(`${f.from}T00:00:00Z`) }),
      ...(f.to && { lte: new Date(`${f.to}T00:00:00Z`) }),
    },
  };

  const showsPosted = !f.status || f.status === 'POSTED';
  const canEnter = await userCan('receipts');
  const [t, format, suppliers, total, receipts, posted] = await Promise.all([
    getTranslations('Receipts'),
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

      <ReceiptFilters
        suppliers={suppliers}
        warehouses={scope.current ? undefined : scope.warehouses}
      />

      {receipts.length === 0 ? (
        f.wh || f.supplier || f.status || f.from || f.to ? (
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
