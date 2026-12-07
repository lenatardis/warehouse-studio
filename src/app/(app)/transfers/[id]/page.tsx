import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import { localName } from '@/lib/localized';
import { localNote } from '@/lib/notes';
import { prisma } from '@/lib/prisma';
import { userCan } from '@/lib/auth';
import { getByName } from '@/lib/by-name';
import { cellHref } from '@/lib/cells';
import { formatAttributes } from '@/lib/variants';
import { LotLabel } from '@/components/Badges';
import { TransferStatusBadge } from '@/components/TransferStatusBadge';
import { loadDestinationCells, loadTransferOptions } from '../data';
import { TransferEditor } from '../TransferEditor';
import { ReceiveForm } from '../ReceiveForm';
import { PageHelp } from '@/components/help/PageHelp';

export default async function TransferPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();

  const transfer = await prisma.transfer.findUnique({
    where: { id },
    select: {
      id: true,
      number: true,
      status: true,
      comment: true,
      fromWarehouseId: true,
      toWarehouseId: true,
      createdAt: true,
      shippedAt: true,
      receivedAt: true,
      createdBy: { select: { name: true, nameUk: true } },
      actor: true,
      from: { select: { code: true, name: true, nameUk: true } },
      to: { select: { code: true, name: true, nameUk: true } },
      lines: {
        orderBy: { position: 'asc' },
        select: {
          id: true,
          position: true,
          lotId: true,
          fromCellId: true,
          qty: true,
          fromCell: { select: { code: true } },
          toCell: { select: { code: true } },
          lot: {
            select: {
              number: true,
              expiresAt: true,
              variantId: true,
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
                      storage: true,
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  });
  if (!transfer) notFound();

  const [t, tu, format, canStock, byName, locale] = await Promise.all([
    getTranslations('Transfers'),
    getTranslations('Units'),
    getFormatter(),
    userCan('stock'),
    getByName(),
    getLocale(),
  ]);
  const when = (d: Date) => format.dateTime(d, { dateStyle: 'medium', timeStyle: 'short' });

  const header = (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1">
        <h1 className="flex flex-wrap items-center gap-3 text-2xl font-semibold">
          <span>{t('title', { number: transfer.number })}</span>
          <TransferStatusBadge status={transfer.status} />
        </h1>
        <p className="text-sm text-muted-foreground">
          {localName(transfer.from, locale)} → {localName(transfer.to, locale)} ·{' '}
          {t('createdBy', {
            date: when(transfer.createdAt),
            who: byName(transfer.createdBy, transfer.actor),
          })}
          {transfer.shippedAt && <> · {t('shippedOn', { date: when(transfer.shippedAt) })}</>}
          {transfer.receivedAt && <> · {t('receivedOn', { date: when(transfer.receivedAt) })}</>}
        </p>
        {transfer.comment && <p className="text-sm">{localNote(transfer.comment, locale)}</p>}
      </div>
      <Link
        href="/transfers"
        className="inline-flex h-9 items-center rounded-md border border-input bg-secondary px-3 text-sm text-secondary-foreground transition-colors hover:border-primary/40 hover:bg-hover hover:text-primary"
      >
        {t('back')}
      </Link>
    </div>
  );

  // ----- Draft: editable -----
  if (transfer.status === 'DRAFT' && canStock) {
    const options = await loadTransferOptions(locale);
    return (
      <div className="container space-y-6">
        {header}
        <PageHelp page="transfer" />
        <TransferEditor
          id={transfer.id}
          options={options}
          initial={{
            fromWarehouseId: String(transfer.fromWarehouseId),
            toWarehouseId: String(transfer.toWarehouseId),
            comment: transfer.comment ?? '',
            lines: transfer.lines.map((l) => ({
              key: `db${l.id}`,
              stock: `${l.lotId}/${l.fromCellId}`,
              qty: String(l.qty),
            })),
          }}
        />
      </div>
    );
  }

  // ----- Shipped or received (or a draft for someone who can't edit it) -----
  const destination =
    transfer.status === 'SHIPPED' && canStock
      ? await loadDestinationCells(transfer.toWarehouseId)
      : null;
  const fromLink = (code: string) => (
    <Link href={cellHref(transfer.from.code, code)} className="font-mono link">
      {code}
    </Link>
  );

  return (
    <div className="container space-y-8">
      {header}
      <PageHelp page="transfer" />

      <section className="panel space-y-3">
        <h2 className="text-lg font-semibold">{t('lines')}</h2>
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[48rem] text-sm">
            <thead className="text-left text-muted-foreground">
              <tr className="border-b">
                <th className="py-2 pr-4 font-normal">#</th>
                <th className="py-2 pr-4 font-normal">{t('colProduct')}</th>
                <th className="py-2 pr-4 font-normal">{t('colLot')}</th>
                <th className="py-2 pr-4 font-normal">
                  {t('colFrom', { warehouse: transfer.from.code })}
                </th>
                <th className="py-2 pr-4 font-normal">
                  {t('colTo', { warehouse: transfer.to.code })}
                </th>
                <th className="py-2 text-right font-normal">{t('colQty')}</th>
              </tr>
            </thead>
            <tbody>
              {transfer.lines.map((l) => {
                const product = l.lot.variant.product;
                return (
                  <tr key={l.id} className="border-b last:border-0">
                    <td className="py-2 pr-4 text-muted-foreground tabular-nums">{l.position}</td>
                    <td className="py-2 pr-4">
                      <Link href={`/products/${product.id}`} className="link">
                        <span className="font-mono">{product.sku}</span> -{' '}
                        {localName(product, locale)}
                      </Link>
                      <span className="text-muted-foreground">
                        {' '}
                        · {formatAttributes(l.lot.variant.attributes, locale)}
                      </span>
                    </td>
                    <td className="py-2 pr-4">
                      <LotLabel id={l.lotId} number={l.lot.number} expiresAt={l.lot.expiresAt} />
                    </td>
                    <td className="py-2 pr-4">{fromLink(l.fromCell.code)}</td>
                    <td className="py-2 pr-4">
                      {l.toCell ? (
                        <Link
                          href={cellHref(transfer.to.code, l.toCell.code)}
                          className="font-mono link"
                        >
                          {l.toCell.code}
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">
                          {transfer.status === 'SHIPPED' ? t('inTransit') : '-'}
                        </span>
                      )}
                    </td>
                    <td className="py-2 text-right whitespace-nowrap tabular-nums">
                      {format.number(l.qty)} {tu(product.uom)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {destination && (
        <ReceiveForm
          transferId={transfer.id}
          to={localName(transfer.to, locale)}
          cells={destination}
          lines={transfer.lines.map((l) => ({
            id: l.id,
            position: l.position,
            lotId: l.lotId,
            variantId: l.lot.variantId,
            storage: l.lot.variant.product.storage,
            qty: l.qty,
            label: `${l.lot.variant.product.sku} ${localName(l.lot.variant.product, locale)} · ${l.lot.number}`,
            unit: tu(l.lot.variant.product.uom),
          }))}
        />
      )}
    </div>
  );
}
