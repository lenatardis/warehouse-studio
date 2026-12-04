import { getByName } from '@/lib/by-name';
import Link from 'next/link';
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
import { MovementFilters } from './MovementFilters';
import { cellHref } from '@/lib/cells';
import { localName } from '@/lib/localized';
import { localNote } from '@/lib/notes';
import { getScope } from '@/lib/warehouses';

const PAGE_SIZE = 50;
const isoDate = z.iso.date().optional().catch(undefined);

const FiltersSchema = z.object({
  q: z.string().trim().max(50).optional().catch(undefined),
  cell: z
    .string()
    .regex(/^[A-Z]-\d{2}-\d{2}$/)
    .optional()
    .catch(undefined),
  reason: z.enum(MovementReason).optional().catch(undefined),
  from: isoDate,
  to: isoDate,
  page: z.coerce.number().int().min(1).default(1).catch(1),
});

const linkClass =
  'flex h-9 items-center rounded-md border border-input bg-secondary px-3 text-secondary-foreground transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-primary data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50';

export default async function MovementsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const f = FiltersSchema.parse(await searchParams);
  const [scope, locale] = await Promise.all([getScope(), getLocale()]);
  // Dates are Kyiv calendar days, and "to" includes the whole day.
  const where: Prisma.MovementWhereInput = {
    reason: f.reason,
    createdAt: {
      ...(f.from && { gte: startOfDay(f.from) }),
      ...(f.to && { lt: endOfDay(f.to) }),
    },
    unit: {
      cell: { warehouseId: scope.current?.id, code: f.cell },
      // SKU or lot number: a lot search lists everything that happened to one
      // batch, which is how a recall is traced.
      ...(f.q && {
        OR: [
          { variant: { product: { sku: { contains: f.q, mode: 'insensitive' } } } },
          { lot: { number: { contains: f.q, mode: 'insensitive' } } },
        ],
      }),
    },
  };

  const byName = await getByName();
  const [t, tr, tu, format, total, movements, cells] = await Promise.all([
    getTranslations('Movements'),
    getTranslations('Reason'),
    getTranslations('Units'),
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
      where: { warehouseId: scope.current?.id },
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

      <MovementFilters cells={cells.map((c) => c.code)} />

      {movements.length === 0 ? (
        f.q || f.cell || f.reason || f.from || f.to ? (
          <EmptyState
            icon={SearchX}
            title={t('empty')}
            action={{ href: '/movements', label: t('reset') }}
          />
        ) : (
          <EmptyState icon={ArrowLeftRight} title={t('emptyNone')} text={t('emptyNoneText')} />
        )
      ) : (
        <div className="relative overflow-x-auto panel">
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
                          {!scope.current && `${m.unit.cell.warehouse.code} · `}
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

      {totalPages > 1 && (
        <div className="flex items-center justify-between">
          <span className="text-sm text-muted-foreground">
            {t('pageInfo', { page: f.page, totalPages })}
          </span>
          <div className="flex gap-2">
            <Link
              href={f.page > 1 ? pageHref(f.page - 1) : '#'}
              aria-disabled={f.page <= 1}
              data-disabled={f.page <= 1}
              className={linkClass}
            >
              {t('prev')}
            </Link>
            <Link
              href={f.page < totalPages ? pageHref(f.page + 1) : '#'}
              aria-disabled={f.page >= totalPages}
              data-disabled={f.page >= totalPages}
              className={linkClass}
            >
              {t('next')}
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
