import Link from 'next/link';
import { Printer } from 'lucide-react';
import { userCan } from '@/lib/auth';
import { notFound } from 'next/navigation';
import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import { localName } from '@/lib/localized';
import { localNote } from '@/lib/notes';
import { prisma } from '@/lib/prisma';
import { cn } from '@/lib/utils';
import { formatAttributes } from '@/lib/variants';
import { LotLabel, StorageBadge } from '@/components/Badges';
import { StatusBadge } from '../../CellParts';
import { loadCells, toCellView, toUnitRow } from '../../data';
import { StockActions } from '../../StockActions';
import { AddGoodsButton } from '../../AddGoodsButton';
import { PageHelp } from '@/components/help/PageHelp';
import { InfoTip } from '@/components/InfoTip';

export default async function CellPage({
  params,
}: {
  params: Promise<{ warehouse: string; code: string }>;
}) {
  const { warehouse, code } = await params;
  if (!/^[A-Z]-\d{2}-\d{2}$/.test(code) || !/^[A-Z]+$/.test(warehouse)) notFound();

  const cell = await prisma.cell.findFirst({
    where: { code, warehouse: { code: warehouse } },
    select: {
      id: true,
      code: true,
      warehouseId: true,
      warehouse: { select: { code: true, name: true, nameUk: true } },
      capacity: true,
      storage: true,
      units: {
        where: { qty: { gt: 0 } },
        // Grouped by product, the lot that expires first on top (the one to pick).
        orderBy: [{ variantId: 'asc' }, { lot: { expiresAt: 'asc' } }],
        select: {
          id: true,
          qty: true,
          variantId: true,
          lot: { select: { id: true, number: true, expiresAt: true } },
          variant: {
            select: {
              attributes: true,
              product: {
                select: { id: true, sku: true, name: true, nameUk: true, uom: true, storage: true },
              },
            },
          },
        },
      },
    },
  });
  if (!cell) notFound();

  const [allowStock, allowReceipts, locale] = await Promise.all([
    userCan('stock'),
    userCan('receipts'),
    getLocale(),
  ]);
  const [movements, allCells, t, tt, tc, tu, tr, tm, format] = await Promise.all([
    prisma.movement.findMany({
      where: { unit: { cellId: cell.id } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 15,
      select: {
        id: true,
        delta: true,
        reason: true,
        note: true,
        createdAt: true,
        receipt: { select: { id: true, number: true } },
        transfer: { select: { id: true, number: true } },
        unit: {
          select: {
            lot: { select: { number: true } },
            variant: {
              select: { product: { select: { sku: true, name: true, nameUk: true, uom: true } } },
            },
          },
        },
      },
    }),
    loadCells(cell.warehouseId),
    getTranslations('CellPage'),
    getTranslations('Tips'),
    getTranslations('Cells'),
    getTranslations('Units'),
    getTranslations('Reason'),
    getTranslations('Movements'),
    getFormatter(),
  ]);

  const view = toCellView(
    cell.warehouse.code,
    cell.code,
    cell.capacity,
    cell.storage,
    cell.units.map(toUnitRow),
  );
  const unit = view.uom ? ` ${tu(view.uom)}` : '';
  // Goods may only move into cells with their own storage condition.
  const moveTargets = (storage: string) =>
    allCells
      .filter((c) => c.id !== cell.id && c.storage === storage)
      .map((c) => ({ id: c.id, code: c.code, free: c.capacity - c.qty }));

  return (
    <div className="container space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="flex items-center gap-3 text-2xl font-semibold">
            <span>
              {t.rich('title', {
                code: cell.code,
                mono: (chunks) => <span className="font-mono">{chunks}</span>,
              })}
            </span>
            <StatusBadge status={view.status} />
            <StorageBadge storage={cell.storage} />
          </h1>
          <p className="text-sm text-muted-foreground">
            {localName(cell.warehouse, locale)} ·{' '}
            {t('location', { aisle: view.aisle, rack: view.rack, shelf: view.shelf })}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {allowReceipts && <AddGoodsButton cellId={cell.id} />}
          <Link
            href={`/labels/cells?warehouse=${cell.warehouse.code}&code=${cell.code}`}
            className="inline-flex h-9 items-center gap-2 rounded-md border border-input bg-secondary px-3 text-sm text-secondary-foreground transition-colors hover:border-primary/40 hover:bg-hover hover:text-primary"
          >
            <Printer aria-hidden className="size-4" />
            {t('printShelfLabel')}
          </Link>
          {cell.units.length > 0 && (
            <Link
              href={`/labels/lots?cell=${cell.id}`}
              className="inline-flex h-9 items-center gap-2 rounded-md border border-input bg-secondary px-3 text-sm text-secondary-foreground transition-colors hover:border-primary/40 hover:bg-hover hover:text-primary"
            >
              <Printer aria-hidden className="size-4" />
              {t('printLotLabels')}
            </Link>
          )}
          <Link
            href="/cells"
            className="inline-flex h-9 items-center rounded-md border border-input bg-secondary px-3 text-sm text-secondary-foreground transition-colors hover:border-primary/40 hover:bg-hover hover:text-primary"
          >
            {t('back')}
          </Link>
        </div>
      </div>
      <PageHelp page="cell" />

      <div className="max-w-xl space-y-2">
        <p className="text-sm tabular-nums">
          {t('fill', {
            pct: view.pct,
            qty: format.number(view.qty),
            capacity: format.number(view.capacity) + unit,
          })}
        </p>
        <div
          role="meter"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.min(view.pct, 100)}
          aria-label={tc('legendTitle')}
          className="h-3 overflow-hidden rounded-full bg-primary/15"
        >
          <div
            className="h-full anim-grow-x rounded-full bg-primary"
            style={{ width: `${Math.min(view.pct, 100)}%` }}
          />
        </div>
      </div>

      <section className="panel space-y-3">
        <h2 className="flex items-center gap-1.5 text-lg font-semibold">
          {t('contents')}
          <InfoTip>{tt('fefo')}</InfoTip>
        </h2>
        {cell.units.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('emptyCell')}</p>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[44rem] text-sm">
              <thead className="text-left text-muted-foreground">
                <tr className="border-b">
                  <th className="py-2 pr-4 font-normal">{t('colProduct')}</th>
                  <th className="py-2 pr-4 font-normal">{t('colVariant')}</th>
                  <th className="py-2 pr-4 font-normal">{t('colLot')}</th>
                  <th className="py-2 pr-4 text-right font-normal">{t('colQty')}</th>
                  <th className="py-2 font-normal">
                    <span className="sr-only">{tm('colDetails')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {cell.units.map((u) => (
                  <tr key={u.id} className="border-b last:border-0">
                    <td className="py-2 pr-4">
                      <Link href={`/products/${u.variant.product.id}`} className="link">
                        <span className="font-mono">{u.variant.product.sku}</span>
                        <span className="text-muted-foreground">
                          {' '}
                          - {localName(u.variant.product, locale)}
                        </span>
                      </Link>
                    </td>
                    <td className="py-2 pr-4">{formatAttributes(u.variant.attributes, locale)}</td>
                    <td className="py-2 pr-4">
                      <LotLabel id={u.lot.id} number={u.lot.number} expiresAt={u.lot.expiresAt} />
                    </td>
                    <td className="py-2 pr-4 text-right whitespace-nowrap tabular-nums">
                      {format.number(u.qty)} {tu(u.variant.product.uom)}
                    </td>
                    <td className="py-2">
                      {allowStock && (
                        <StockActions
                          lotId={u.lot.id}
                          cellId={cell.id}
                          cellCode={cell.code}
                          warehouse={cell.warehouse.code}
                          sku={u.variant.product.sku}
                          name={localName(u.variant.product, locale)}
                          label={`${formatAttributes(u.variant.attributes, locale)} · ${t('lot', { lot: u.lot.number })}`}
                          available={u.qty}
                          unit={tu(u.variant.product.uom)}
                          cells={moveTargets(u.variant.product.storage)}
                        />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel space-y-3">
        <h2 className="text-lg font-semibold">{t('recent')}</h2>
        {movements.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('noMovements')}</p>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[44rem] text-sm">
              <thead className="text-left text-muted-foreground">
                <tr className="border-b">
                  <th className="py-2 pr-4 font-normal">{t('colDate')}</th>
                  <th className="py-2 pr-4 font-normal">{t('colProduct')}</th>
                  <th className="py-2 pr-4 font-normal">{t('colLot')}</th>
                  <th className="py-2 pr-4 font-normal">{t('colReason')}</th>
                  <th className="py-2 pr-4 text-right font-normal">{t('colChange')}</th>
                  <th className="py-2 font-normal">{tm('colDetails')}</th>
                </tr>
              </thead>
              <tbody>
                {movements.map((m) => (
                  <tr key={m.id} className="border-b last:border-0">
                    <td className="py-2 pr-4 whitespace-nowrap tabular-nums">
                      {format.dateTime(m.createdAt, { dateStyle: 'medium', timeStyle: 'short' })}
                    </td>
                    <td className="py-2 pr-4">
                      <span className="font-mono">{m.unit.variant.product.sku}</span> -{' '}
                      {localName(m.unit.variant.product, locale)}
                    </td>
                    <td className="py-2 pr-4 font-mono text-xs">{m.unit.lot.number}</td>
                    <td className="py-2 pr-4">{tr(m.reason)}</td>
                    <td
                      className={cn(
                        'py-2 pr-4 text-right font-medium whitespace-nowrap tabular-nums',
                        m.delta > 0 ? 'text-emerald-700' : 'text-foreground',
                      )}
                    >
                      {m.delta > 0 ? '+' : '−'}
                      {format.number(Math.abs(m.delta))} {tu(m.unit.variant.product.uom)}
                    </td>
                    <td className="py-2 text-muted-foreground">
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
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
