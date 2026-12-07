import Link from 'next/link';
import { RowChevron } from '@/components/RowChevron';
import { SearchX, Waypoints } from 'lucide-react';
import { FilterBar } from '@/components/FilterBar';
import { endOfDay, startOfDay } from '@/lib/dates';
import type { Prisma } from '@/generated/prisma/client';
import { z } from 'zod';
import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import { localName } from '@/lib/localized';
import { prisma } from '@/lib/prisma';
import { userCan } from '@/lib/auth';
import { getScope } from '@/lib/warehouses';
import { cn } from '@/lib/utils';
import { EmptyState } from '@/components/EmptyState';
import { TransferStatusBadge } from '@/components/TransferStatusBadge';
import { TransferStatus } from '@/generated/prisma/enums';
import { PageHelp } from '@/components/help/PageHelp';

const code = z
  .string()
  .regex(/^[A-Z]{2,10}$/)
  .optional()
  .catch(undefined);
const isoDate = z.iso.date().optional().catch(undefined);
const Filters = z.object({
  status: z.enum(TransferStatus).optional().catch(undefined),
  q: z.string().trim().max(60).optional().catch(undefined),
  /** With one warehouse shown: going out of it, or coming into it. */
  dir: z.enum(['out', 'in']).optional().catch(undefined),
  /** With all warehouses shown: the route. */
  src: code,
  dst: code,
  dateFrom: isoDate,
  dateTo: isoDate,
});

export default async function TransfersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const f = Filters.parse(await searchParams);
  const { status } = f;
  const scope = await getScope();
  const here = scope.current?.id;
  const byCode = (c?: string) => scope.warehouses.find((w) => w.code === c)?.id;
  const where: Prisma.TransferWhereInput = {
    status,
    AND: [
      // Going out of or coming into the warehouse being shown.
      here
        ? f.dir === 'out'
          ? { fromWarehouseId: here }
          : f.dir === 'in'
            ? { toWarehouseId: here }
            : { OR: [{ fromWarehouseId: here }, { toWarehouseId: here }] }
        : { fromWarehouseId: byCode(f.src), toWarehouseId: byCode(f.dst) },
      // Number, or a product (SKU or name) or lot on any of its lines.
      f.q
        ? {
            OR: [
              { number: { contains: f.q, mode: 'insensitive' } },
              {
                lines: {
                  some: {
                    lot: {
                      OR: [
                        { number: { contains: f.q, mode: 'insensitive' } },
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
              },
            ],
          }
        : {},
      {
        createdAt: {
          ...(f.dateFrom && { gte: startOfDay(f.dateFrom) }),
          ...(f.dateTo && { lt: endOfDay(f.dateTo) }),
        },
      },
    ],
  };
  const filtered = Boolean(f.q || f.dir || f.src || f.dst || f.dateFrom || f.dateTo || status);
  const [t, ts, tf, format, canEdit, locale, transfers] = await Promise.all([
    getTranslations('Transfers'),
    getTranslations('Transfers.status'),
    getTranslations('Filters'),
    getFormatter(),
    userCan('stock'),
    getLocale(),
    prisma.transfer.findMany({
      where,
      orderBy: { id: 'desc' },
      take: 100,
      select: {
        id: true,
        number: true,
        status: true,
        createdAt: true,
        shippedAt: true,
        receivedAt: true,
        from: { select: { name: true, nameUk: true } },
        to: { select: { name: true, nameUk: true } },
        lines: { select: { qty: true } },
      },
    }),
  ]);
  // Status pills keep the other filters.
  const filterHref = (s?: TransferStatus) => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...f, status: s })) if (v) sp.set(k, String(v));
    const qs = sp.toString();
    return qs ? `/transfers?${qs}` : '/transfers';
  };
  const warehouseOptions = scope.warehouses.map((w) => ({ value: w.code, label: w.name }));

  return (
    <div className="container space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold">{t('listTitle')}</h1>
          <p className="text-sm text-muted-foreground">{t('subtitle')}</p>
        </div>
        {canEdit && (
          <Link
            href="/transfers/new"
            className="inline-flex h-9 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground"
          >
            {t('new')}
          </Link>
        )}
      </div>
      <PageHelp page="transfers" />

      <nav aria-label={t('filter')} className="flex flex-wrap gap-1.5">
        {[undefined, ...Object.values(TransferStatus)].map((s) => (
          <Link
            key={s ?? 'all'}
            href={filterHref(s)}
            aria-current={s === status ? 'page' : undefined}
            className={cn(
              'inline-flex h-8 items-center rounded-full border px-3 text-sm',
              s === status ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-hover',
            )}
          >
            {s ? ts(s) : t('all')}
          </Link>
        ))}
      </nav>

      <FilterBar
        fields={[
          {
            kind: 'search',
            param: 'q',
            label: tf('search'),
            placeholder: t('searchPlaceholder'),
          },
          ...(here
            ? [
                {
                  kind: 'select' as const,
                  param: 'dir',
                  label: t('direction'),
                  allLabel: tf('all'),
                  options: [
                    { value: 'out', label: t('dirOut') },
                    { value: 'in', label: t('dirIn') },
                  ],
                },
              ]
            : [
                {
                  kind: 'select' as const,
                  param: 'src',
                  label: t('from'),
                  allLabel: tf('all'),
                  options: warehouseOptions,
                },
                {
                  kind: 'select' as const,
                  param: 'dst',
                  label: t('to'),
                  allLabel: tf('all'),
                  options: warehouseOptions,
                },
              ]),
          { kind: 'date', param: 'dateFrom', label: tf('dateFrom') },
          { kind: 'date', param: 'dateTo', label: tf('dateTo') },
        ]}
      />

      {transfers.length === 0 ? (
        filtered ? (
          <EmptyState
            icon={SearchX}
            title={t('noMatch')}
            action={{ href: '/transfers', label: tf('reset') }}
          />
        ) : (
          <EmptyState icon={Waypoints} title={t('empty')} text={t('emptyText')} />
        )
      ) : (
        <div className="relative panel overflow-x-auto">
          <table className="w-full min-w-[40rem] text-sm">
            <thead className="text-left text-muted-foreground">
              <tr className="border-b">
                <th className="py-2 pr-4 font-normal">{t('colNumber')}</th>
                <th className="py-2 pr-4 font-normal">{t('colRoute')}</th>
                <th className="py-2 pr-4 font-normal">{t('colStatus')}</th>
                <th className="py-2 pr-4 text-right font-normal">{t('colQty')}</th>
                <th className="py-2 font-normal">{t('colDate')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {transfers.map((tr) => (
                <tr key={tr.id} className="group row-link border-b last:border-0">
                  <td className="py-2 pr-4">
                    <Link href={`/transfers/${tr.id}`} className="row-target font-mono font-medium">
                      {tr.number}
                    </Link>
                  </td>
                  <td className="py-2 pr-4">
                    {localName(tr.from, locale)} → {localName(tr.to, locale)}
                  </td>
                  <td className="py-2 pr-4">
                    <TransferStatusBadge status={tr.status} />
                  </td>
                  <td className="py-2 pr-4 text-right tabular-nums">
                    {t('linesQty', {
                      lines: tr.lines.length,
                      qty: format.number(tr.lines.reduce((s, l) => s + l.qty, 0)),
                    })}
                  </td>
                  <td className="py-2 whitespace-nowrap text-muted-foreground tabular-nums">
                    {format.dateTime(tr.receivedAt ?? tr.shippedAt ?? tr.createdAt, {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </td>
                  <RowChevron />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
