import { getByName } from '@/lib/by-name';
import Link from 'next/link';
import { Pagination } from '@/components/Pagination';
import { ArrowLeftRight, SearchX } from 'lucide-react';
import { EmptyState } from '@/components/EmptyState';
import { z } from 'zod';
import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import { prisma } from '@/lib/prisma';
import { MovementReason } from '@/generated/prisma/enums';
import type { Prisma } from '@/generated/prisma/client';
import { formatAttributes } from '@/lib/variants';
import { cn } from '@/lib/utils';
import { endOfDay, startOfDay } from '@/lib/dates';
import { FilterBar } from '@/components/FilterBar';
import { cellHref } from '@/lib/cells';
import { localName } from '@/lib/localized';
import { localNote } from '@/lib/notes';
import { getScope } from '@/lib/warehouses';
import { PageHelp } from '@/components/help/PageHelp';

const PAGE_SIZE = 50;
const isoDate = z.iso.date().optional().catch(undefined);

const FiltersSchema = z.object({
  wh: z.string().max(20).optional().catch(undefined),
  q: z.string().trim().max(50).optional().catch(undefined),
  cell: z
    .string()
    .regex(/^[A-Z]-\d{2}-\d{2}$/)
    .optional()
    .catch(undefined),
  reason: z.enum(MovementReason).optional().catch(undefined),
  /** For transfer movements: the other warehouse (where it came from / went to). */
  peer: z
    .string()
    .regex(/^[A-Z]{2,10}$/)
    .optional()
    .catch(undefined),
  from: isoDate,
  to: isoDate,
  page: z.coerce.number().int().min(1).default(1).catch(1),
});

export default async function MovementsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const f = FiltersSchema.parse(await searchParams);
  const [scope, locale] = await Promise.all([getScope(), getLocale()]);
  // The sidebar's warehouse, or with "all warehouses" the one picked in the filter.
  const warehouse = scope.current ?? scope.warehouses.find((w) => w.code === f.wh);
  const isTransfer = f.reason === 'TRANSFER_IN' || f.reason === 'TRANSFER_OUT';
  // Only with a transfer reason, and never the warehouse the list is about.
  const peerOptions = isTransfer ? scope.warehouses.filter((w) => w.id !== warehouse?.id) : [];
  const peer = peerOptions.find((w) => w.code === f.peer);
  const q = f.q && { contains: f.q, mode: 'insensitive' as const };
  // Dates are Kyiv calendar days, and "to" includes the whole day.
  const where: Prisma.MovementWhereInput = {
    reason: f.reason,
    createdAt: {
      ...(f.from && { gte: startOfDay(f.from) }),
      ...(f.to && { lt: endOfDay(f.to) }),
    },
    unit: { cell: { warehouseId: warehouse?.id, code: f.cell } },
    // Arriving from / sent to another warehouse.
    ...(peer && {
      transfer:
        f.reason === 'TRANSFER_IN' ? { fromWarehouseId: peer.id } : { toWarehouseId: peer.id },
    }),
    // Product (SKU or name in either language), lot or document number. A lot
    // search lists everything that happened to one batch: that's how a recall
    // is traced.
    ...(q && {
      OR: [
        { unit: { variant: { product: { sku: q } } } },
        { unit: { variant: { product: { name: q } } } },
        { unit: { variant: { product: { nameUk: q } } } },
        { unit: { lot: { number: q } } },
        { receipt: { number: q } },
        { transfer: { number: q } },
      ],
    }),
  };

  const byName = await getByName();
  const [t, tr, tu, tf, tt, format, total, movements, cells] = await Promise.all([
    getTranslations('Movements'),
    getTranslations('Reason'),
    getTranslations('Units'),
    getTranslations('Filters'),
    getTranslations('Tips'),
    getFormatter(),
    prisma.movement.count({ where }),
    prisma.movement.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (f.page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true,
        delta: true,
        reason: true,
        note: true,
        createdBy: { select: { name: true, nameUk: true } },
        actor: true,
        batchId: true,
        createdAt: true,
        receipt: { select: { id: true, number: true } },
        transfer: { select: { id: true, number: true } },
        unit: {
          select: {
            cell: { select: { code: true, warehouse: { select: { code: true } } } },
            lot: { select: { number: true } },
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
    prisma.cell.findMany({
      where: { warehouseId: warehouse?.id },
      distinct: ['code'],
      orderBy: { code: 'asc' },
      select: { code: true },
    }),
  ]);

  // The other half of each MOVE on this page, to show "from" / "to".
  const batchIds = movements.flatMap((m) => (m.batchId ? [m.batchId] : []));
  const partners = batchIds.length
    ? await prisma.movement.findMany({
        where: { batchId: { in: batchIds } },
        select: { id: true, batchId: true, unit: { select: { cell: { select: { code: true } } } } },
      })
    : [];
  const otherCell = (id: number, batchId: string | null) =>
    partners.find((p) => p.batchId === batchId && p.id !== id)?.unit.cell?.code;

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pageHref = (page: number) => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...f, page })) if (v) sp.set(k, String(v));
    return `/movements?${sp.toString()}`;
  };

  return (
    <div className="container space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        <p className="text-sm text-muted-foreground">{t('subtitle', { count: total })}</p>
      </div>
      <PageHelp page="movements" />

      <FilterBar
        fields={[
          {
            kind: 'search',
            param: 'q',
            label: tf('search'),
            placeholder: t('searchPlaceholder'),
            tip: tt('lotSearch'),
          },
          ...(scope.current
            ? []
            : [
                {
                  kind: 'select' as const,
                  param: 'wh',
                  label: t('filterWarehouse'),
                  allLabel: tf('all'),
                  options: scope.warehouses.map((w) => ({ value: w.code, label: w.name })),
                  clears: ['cell', 'peer'],
                },
              ]),
          {
            kind: 'select',
            param: 'cell',
            label: t('filterCell'),
            allLabel: tf('all'),
            options: cells.map((c) => ({ value: c.code, label: c.code })),
          },
          {
            kind: 'select',
            param: 'reason',
            label: t('filterReason'),
            allLabel: tf('all'),
            options: Object.values(MovementReason).map((r) => ({ value: r, label: tr(r) })),
            clears: ['peer'],
          },
          ...(isTransfer
            ? [
                {
                  kind: 'select' as const,
                  param: 'peer',
                  label: t(
                    f.reason === 'TRANSFER_IN' ? 'filterFromWarehouse' : 'filterToWarehouse',
                  ),
                  allLabel: tf('all'),
                  options: peerOptions.map((w) => ({ value: w.code, label: w.name })),
                },
              ]
            : []),
          { kind: 'date', param: 'from', label: tf('dateFrom') },
          { kind: 'date', param: 'to', label: tf('dateTo') },
        ]}
      />

      {movements.length === 0 ? (
        f.wh || f.q || f.cell || f.reason || f.peer || f.from || f.to ? (
          <EmptyState
            icon={SearchX}
            title={t('empty')}
            action={{ href: '/movements', label: tf('reset') }}
          />
        ) : (
          <EmptyState icon={ArrowLeftRight} title={t('emptyNone')} text={t('emptyNoneText')} />
        )
      ) : (
        <div className="relative panel overflow-x-auto">
          <table className="w-full min-w-[54rem] text-sm">
            <thead className="text-left text-muted-foreground">
              <tr className="border-b">
                <th className="py-2 pr-4 font-normal">{t('colDate')}</th>
                <th className="py-2 pr-4 font-normal">{t('colReason')}</th>
                <th className="py-2 pr-4 font-normal">{t('colProduct')}</th>
                <th className="py-2 pr-4 font-normal">{t('colCell')}</th>
                <th className="py-2 pr-4 text-right font-normal">{t('colChange')}</th>
                <th className="py-2 pr-4 font-normal">{t('colDetails')}</th>
                <th className="py-2 font-normal">{t('colBy')}</th>
              </tr>
            </thead>
            <tbody>
              {movements.map((m) => {
                const product = m.unit.variant.product;
                const partner = m.reason === 'MOVE' ? otherCell(m.id, m.batchId) : undefined;
                return (
                  <tr key={m.id} className="border-b last:border-0">
                    <td className="py-2 pr-4 whitespace-nowrap tabular-nums">
                      {format.dateTime(m.createdAt, { dateStyle: 'medium', timeStyle: 'short' })}
                    </td>
                    <td className="py-2 pr-4 whitespace-nowrap">{tr(m.reason)}</td>
                    <td className="py-2 pr-4">
                      <Link href={`/products/${product.id}`} className="link">
                        <span className="font-mono">{product.sku}</span> -{' '}
                        {localName(product, locale)}
                      </Link>
                      <span className="text-muted-foreground">
                        {' '}
                        · {formatAttributes(m.unit.variant.attributes, locale)}
                      </span>
                      <span className="block font-mono text-xs text-muted-foreground">
                        {t('lot', { lot: m.unit.lot.number })}
                      </span>
                    </td>
                    <td className="py-2 pr-4 whitespace-nowrap">
                      {m.unit.cell && (
                        <Link
                          href={cellHref(m.unit.cell.warehouse.code, m.unit.cell.code)}
                          className="font-mono link"
                        >
                          {!warehouse && `${m.unit.cell.warehouse.code} · `}
                          {m.unit.cell.code}
                        </Link>
                      )}
                    </td>
                    <td
                      className={cn(
                        'py-2 pr-4 text-right font-medium whitespace-nowrap tabular-nums',
                        m.delta > 0 && 'text-emerald-700',
                      )}
                    >
                      {m.delta > 0 ? '+' : '−'}
                      {format.number(Math.abs(m.delta))} {tu(product.uom)}
                    </td>
                    <td className="py-2 pr-4 text-muted-foreground">
                      {m.receipt ? (
                        <Link href={`/receipts/${m.receipt.id}`} className="link">
                          {t('receipt', { number: m.receipt.number })}
                        </Link>
                      ) : m.transfer ? (
                        <Link href={`/transfers/${m.transfer.id}`} className="link">
                          {t('transfer', { number: m.transfer.number })}
                        </Link>
                      ) : (
                        <>
                          {partner && m.unit.cell && (
                            <Link
                              href={cellHref(m.unit.cell.warehouse.code, partner)}
                              className="link"
                            >
                              {t(m.delta < 0 ? 'toCell' : 'fromCell', { cell: partner })}
                            </Link>
                          )}
                          {partner && m.note && ' · '}
                          {localNote(m.note, locale)}
                        </>
                      )}
                    </td>
                    <td className="py-2 whitespace-nowrap text-muted-foreground">
                      {byName(m.createdBy, m.actor)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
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
