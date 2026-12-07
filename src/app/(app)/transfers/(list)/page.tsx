import Link from 'next/link';
import { RowChevron } from '@/components/RowChevron';
import { Waypoints } from 'lucide-react';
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

const Filters = z.object({ status: z.enum(TransferStatus).optional().catch(undefined) });

export default async function TransfersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { status } = Filters.parse(await searchParams);
  const scope = await getScope();
  const where = {
    status,
    // Going out of or coming into the warehouse being shown.
    ...(scope.current && {
      OR: [{ fromWarehouseId: scope.current.id }, { toWarehouseId: scope.current.id }],
    }),
  };
  const [t, ts, format, canEdit, locale, transfers] = await Promise.all([
    getTranslations('Transfers'),
    getTranslations('Transfers.status'),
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
  const filterHref = (s?: TransferStatus) => (s ? `/transfers?status=${s}` : '/transfers');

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

      {transfers.length === 0 ? (
        <EmptyState icon={Waypoints} title={t('empty')} text={t('emptyText')} />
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
