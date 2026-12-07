import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import { localName } from '@/lib/localized';
import { localNote } from '@/lib/notes';
import { Printer } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { getByName } from '@/lib/by-name';
import { cellHref } from '@/lib/cells';
import { cn } from '@/lib/utils';
import { formatAttributes } from '@/lib/variants';
import { LotLabel, RxBadge, StorageBadge } from '@/components/Badges';
import { PageHelp } from '@/components/help/PageHelp';
import { InfoTip } from '@/components/InfoTip';
import { EXPIRING_SOON_DAYS } from '@/lib/lots';

/**
 * One lot: where it is now, in every warehouse, and everything that happened
 * to it. What a lot label's QR code opens, and the page for tracing a recall.
 */
export default async function LotPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();

  const lot = await prisma.lot.findUnique({
    where: { id },
    select: {
      id: true,
      number: true,
      expiresAt: true,
      variant: {
        select: {
          attributes: true,
          product: {
            select: {
              id: true,
              sku: true,
              name: true,
              nameUk: true,
              uom: true,
              rx: true,
              storage: true,
            },
          },
        },
      },
      units: {
        where: { qty: { gt: 0 } },
        orderBy: [{ cell: { warehouseId: 'asc' } }, { cell: { code: 'asc' } }],
        select: {
          id: true,
          qty: true,
          cell: {
            select: {
              id: true,
              code: true,
              warehouse: { select: { code: true, name: true, nameUk: true } },
            },
          },
        },
      },
    },
  });
  if (!lot) notFound();

  const [movements, inTransit, t, tt, tm, tr, tu, format, byName, locale] = await Promise.all([
    prisma.movement.findMany({
      where: { unit: { lotId: id } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 50,
      select: {
        id: true,
        delta: true,
        reason: true,
        note: true,
        createdAt: true,
        createdBy: { select: { name: true, nameUk: true } },
        actor: true,
        receipt: { select: { id: true, number: true } },
        transfer: { select: { id: true, number: true } },
        unit: {
          select: { cell: { select: { code: true, warehouse: { select: { code: true } } } } },
        },
      },
    }),
    prisma.transferLine.aggregate({
      where: { lotId: id, transfer: { status: 'SHIPPED' } },
      _sum: { qty: true },
    }),
    getTranslations('LotPage'),
    getTranslations('Tips'),
    getTranslations('Movements'),
    getTranslations('Reason'),
    getTranslations('Units'),
    getFormatter(),
    getByName(),
    getLocale(),
  ]);
  const product = lot.variant.product;
  const unit = tu(product.uom);
  const total = lot.units.reduce((s, u) => s + u.qty, 0);
  const transit = inTransit._sum.qty ?? 0;

  return (
    <div className="container space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold">{t('title', { lot: lot.number })}</h1>
          <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <Link href={`/products/${product.id}`} className="link">
              <span className="font-mono text-foreground">{product.sku}</span> -{' '}
              {localName(product, locale)}
            </Link>
            <span>· {formatAttributes(lot.variant.attributes, locale)}</span>
            <RxBadge rx={product.rx} />
            <StorageBadge storage={product.storage} />
          </p>
          <div className="flex items-center gap-1.5">
            <LotLabel number={lot.number} expiresAt={lot.expiresAt} />
            <InfoTip>{tt('lotExpiry', { days: EXPIRING_SOON_DAYS })}</InfoTip>
          </div>
        </div>
        <Link
          href={`/labels/lots?lot=${lot.id}`}
          className="inline-flex h-9 items-center gap-2 rounded-md border border-input bg-secondary px-3 text-sm text-secondary-foreground transition-colors hover:border-primary/40 hover:bg-hover hover:text-primary"
        >
          <Printer aria-hidden className="size-4" />
          {t('printLabels')}
        </Link>
      </div>
      <PageHelp page="lot" />

      <section className="panel space-y-3">
        <h2 className="text-lg font-semibold">
          {t('whereNow')}{' '}
          <span className="text-sm font-normal text-muted-foreground tabular-nums">
            {t('total', { qty: `${format.number(total)} ${unit}` })}
            {transit > 0 && ` · ${t('inTransit', { qty: `${format.number(transit)} ${unit}` })}`}
          </span>
        </h2>
        {lot.units.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('noStock')}</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {lot.units.map((u) =>
              u.cell ? (
                <li key={u.id}>
                  <Link
                    href={cellHref(u.cell.warehouse.code, u.cell.code)}
                    className="inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm hover:bg-hover"
                  >
                    <span className="text-muted-foreground">
                      {localName(u.cell.warehouse, locale)}
                    </span>
                    <span className="font-mono">{u.cell.code}</span>
                    <span className="tabular-nums">
                      {format.number(u.qty)} {unit}
                    </span>
                  </Link>
                </li>
              ) : null,
            )}
          </ul>
        )}
      </section>

      <section className="panel space-y-3">
        <h2 className="text-lg font-semibold">{t('history')}</h2>
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[40rem] text-sm">
            <thead className="text-left text-muted-foreground">
              <tr className="border-b">
                <th className="py-2 pr-4 font-normal">{tm('colDate')}</th>
                <th className="py-2 pr-4 font-normal">{tm('colReason')}</th>
                <th className="py-2 pr-4 font-normal">{tm('colCell')}</th>
                <th className="py-2 pr-4 text-right font-normal">{tm('colChange')}</th>
                <th className="py-2 pr-4 font-normal">{tm('colDetails')}</th>
                <th className="py-2 font-normal">{tm('colBy')}</th>
              </tr>
            </thead>
            <tbody>
              {movements.map((m) => (
                <tr key={m.id} className="border-b last:border-0">
                  <td className="py-2 pr-4 whitespace-nowrap tabular-nums">
                    {format.dateTime(m.createdAt, { dateStyle: 'medium', timeStyle: 'short' })}
                  </td>
                  <td className="py-2 pr-4 whitespace-nowrap">{tr(m.reason)}</td>
                  <td className="py-2 pr-4 whitespace-nowrap">
                    {m.unit.cell && (
                      <Link
                        href={cellHref(m.unit.cell.warehouse.code, m.unit.cell.code)}
                        className="font-mono link"
                      >
                        {m.unit.cell.warehouse.code} · {m.unit.cell.code}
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
                    {format.number(Math.abs(m.delta))} {unit}
                  </td>
                  <td className="py-2 pr-4 text-muted-foreground">
                    {m.receipt ? (
                      <Link href={`/receipts/${m.receipt.id}`} className="link">
                        {tm('receipt', { number: m.receipt.number })}
                      </Link>
                    ) : m.transfer ? (
                      <Link href={`/transfers/${m.transfer.id}`} className="link">
                        {tm('transfer', { number: m.transfer.number })}
                      </Link>
                    ) : (
                      localNote(m.note, locale)
                    )}
                  </td>
                  <td className="py-2 whitespace-nowrap text-muted-foreground">
                    {byName(m.createdBy, m.actor)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
