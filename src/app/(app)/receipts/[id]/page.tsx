import { getByName } from '@/lib/by-name';
import Link from 'next/link';
import { Printer } from 'lucide-react';
import { cellHref } from '@/lib/cells';
import { notFound } from 'next/navigation';
import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import { localName } from '@/lib/localized';
import { localNote } from '@/lib/notes';
import { prisma } from '@/lib/prisma';
import { ReceiptStatusBadge } from '@/components/ReceiptStatusBadge';
import {
  centsToNumber,
  centsToString,
  lineTotalCents,
  sumLinesCents,
  toBaseCents,
  toCents,
} from '@/lib/money';
import { formatAttributes } from '@/lib/variants';
import { cn } from '@/lib/utils';
import { CancelReceiptButton } from '../CancelReceiptButton';
import { PrintButton } from '@/components/PrintButton';
import { PaymentStatusBadge } from '@/components/PaymentStatusBadge';
import { paymentStatus, sumPaidCents } from '@/lib/payables';
import { DeletePaymentButton, PaymentForm } from '../Payments';
import { todayInKyiv } from '../data';
import { requireUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { loadEditorOptions } from '../data';
import { ReceiptEditor } from '../ReceiptEditor';
import { PageHelp } from '@/components/help/PageHelp';
import { InfoTip } from '@/components/InfoTip';

export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();

  const receipt = await prisma.receipt.findUnique({
    where: { id },
    include: {
      supplier: { select: { id: true, name: true, nameUk: true } },
      warehouse: { select: { code: true, name: true, nameUk: true } },
      createdBy: { select: { name: true, nameUk: true } },
      payments: {
        orderBy: [{ date: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          date: true,
          amount: true,
          note: true,
          createdBy: { select: { name: true, nameUk: true } },
          actor: true,
        },
      },
      lines: {
        orderBy: { position: 'asc' },
        include: {
          cell: { select: { code: true } },
          variant: {
            select: {
              attributes: true,
              product: { select: { id: true, sku: true, name: true, nameUk: true, uom: true } },
            },
          },
        },
      },
      movements: {
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          delta: true,
          reason: true,
          createdAt: true,
          createdBy: { select: { name: true, nameUk: true } },
          actor: true,
          unit: {
            select: {
              cell: { select: { code: true } },
              lot: { select: { number: true } },
              variant: {
                select: { product: { select: { sku: true, name: true, nameUk: true, uom: true } } },
              },
            },
          },
        },
      },
    },
  });
  if (!receipt) notFound();
  // Posting and cancelling write movements, which record who did it.
  const byName = await getByName();
  const byWhom = (reason: string) => {
    const m = receipt.movements.find((x) => x.reason === reason);
    return m ? byName(m.createdBy, m.actor) : undefined;
  };
  const postedBy = byWhom('RECEIPT');
  const cancelledBy = byWhom('RECEIPT_REVERSAL');

  const [t, tl, tu, tr, ta, tp, tt, format, locale] = await Promise.all([
    getTranslations('Receipt'),
    getTranslations('Receipts'),
    getTranslations('Units'),
    getTranslations('Reason'),
    getTranslations('App'),
    getTranslations('Payments'),
    getTranslations('Tips'),
    getFormatter(),
    getLocale(),
  ]);

  const header = (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1">
        <h1 className="flex flex-wrap items-center gap-3 text-2xl font-semibold">
          <span>{t('title', { number: receipt.number })}</span>
          <ReceiptStatusBadge status={receipt.status} />
        </h1>
        <p className="text-sm text-muted-foreground">
          <Link href={`/suppliers/${receipt.supplier.id}`} className="link">
            {localName(receipt.supplier, locale)}
          </Link>
          {' → '}
          {localName(receipt.warehouse, locale)}
          {' · '}
          {format.dateTime(receipt.date, { dateStyle: 'long', timeZone: 'UTC' })}
        </p>
      </div>
      <div className="flex gap-2 print:hidden">
        {receipt.status !== 'DRAFT' && <PrintButton />}
        {receipt.status === 'POSTED' && (
          <Link
            href={`/labels/lots?receipt=${receipt.id}`}
            className="inline-flex h-9 items-center gap-2 rounded-md border border-input bg-secondary px-3 text-sm text-secondary-foreground transition-colors hover:border-primary/40 hover:bg-hover hover:text-primary"
          >
            <Printer aria-hidden className="size-4" />
            {t('printLotLabels')}
          </Link>
        )}
        <Link
          href="/receipts"
          className="inline-flex h-9 items-center rounded-md border border-input bg-secondary px-3 text-sm text-secondary-foreground transition-colors hover:border-primary/40 hover:bg-hover hover:text-primary"
        >
          {t('back')}
        </Link>
      </div>
    </div>
  );

  // ----- Draft: editable -----
  const { role } = await requireUser();
  if (receipt.status === 'DRAFT' && can(role, 'receipts')) {
    const options = await loadEditorOptions(locale);
    return (
      <div className="container space-y-6">
        {header}
        <PageHelp page="receipt" />
        <ReceiptEditor
          id={receipt.id}
          version={receipt.updatedAt.toISOString()}
          options={options}
          initial={{
            supplierId: String(receipt.supplierId),
            warehouseId: String(receipt.warehouseId),
            number: receipt.number,
            date: receipt.date.toISOString().slice(0, 10),
            currency: receipt.currency,
            exchangeRate: receipt.exchangeRate.toString(),
            docTotal: receipt.docTotal.toFixed(2),
            comment: localNote(receipt.comment ?? '', locale),
            lines: receipt.lines.map((l) => ({
              key: `db${l.id}`,
              variantId: String(l.variantId),
              cellId: String(l.cellId),
              qty: String(l.qty),
              unitPrice: l.unitPrice.toString(),
              lotNumber: l.lotNumber,
              expiresAt: l.expiresAt.toISOString().slice(0, 10),
            })),
          }}
        />
      </div>
    );
  }

  // ----- Posted or cancelled: read-only document -----
  const cur = receipt.currency;
  const money = (cents: bigint, currency: string = cur) =>
    format.number(centsToNumber(cents), { style: 'currency', currency });
  const docCents = toCents(receipt.docTotal);
  const paidCents = sumPaidCents(receipt.payments);
  const owedCents = docCents - paidCents > 0n ? docCents - paidCents : 0n;
  const price = (p: { toString(): string }) =>
    format.number(Number(p.toString()), {
      style: 'currency',
      currency: cur,
      maximumFractionDigits: 4,
    });
  const when = (d: Date) => format.dateTime(d, { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <div className="container space-y-8 print:max-w-none print:space-y-6 print:px-0">
      <p className="hidden text-sm print:block">
        <strong>{ta('name')}</strong> · {ta('tagline')} · {t('printTitle')}
      </p>
      {header}
      <PageHelp page="receipt" />

      <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className="text-muted-foreground">{t('docTotalShort')}</dt>
          <dd className="font-medium tabular-nums">{money(docCents)}</dd>
        </div>
        {cur !== 'UAH' && (
          <>
            <div>
              <dt className="text-muted-foreground">{t('rate', { currency: cur })}</dt>
              <dd className="tabular-nums">{receipt.exchangeRate.toString()}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{t('inBase')}</dt>
              <dd className="tabular-nums">
                {money(toBaseCents(docCents, receipt.exchangeRate), 'UAH')}
              </dd>
            </div>
          </>
        )}
        <div>
          <dt className="text-muted-foreground">{tl('colStatus')}</dt>
          <dd>
            {receipt.postedAt && t('postedOn', { date: when(receipt.postedAt) })}
            {postedBy && ` · ${postedBy}`}
            {receipt.cancelledAt && (
              <>
                <br />
                {t('cancelledOn', { date: when(receipt.cancelledAt) })}
                {cancelledBy && ` · ${cancelledBy}`}
              </>
            )}
          </dd>
        </div>
        {(receipt.createdBy || receipt.actor) && (
          <div>
            <dt className="text-muted-foreground">{t('enteredBy')}</dt>
            <dd>{byName(receipt.createdBy, receipt.actor)}</dd>
          </div>
        )}
        {receipt.comment && (
          <div className="sm:col-span-2 lg:col-span-4">
            <dt className="text-muted-foreground">{t('comment')}</dt>
            <dd>{localNote(receipt.comment, locale)}</dd>
          </div>
        )}
      </dl>

      <section className="panel space-y-3">
        <h2 className="text-lg font-semibold">{t('lines')}</h2>
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[48rem] text-sm">
            <thead className="text-left text-muted-foreground">
              <tr className="border-b">
                <th className="py-2 pr-4 font-normal">#</th>
                <th className="py-2 pr-4 font-normal">{t('colVariant')}</th>
                <th className="py-2 pr-4 font-normal">{t('colCell')}</th>
                <th className="py-2 pr-4 font-normal">{t('colLot')}</th>
                <th className="py-2 pr-4 text-right font-normal">{t('colQty')}</th>
                <th className="py-2 pr-4 text-right font-normal">{t('colPrice')}</th>
                <th className="py-2 text-right font-normal">{t('colAmount')}</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {receipt.lines.map((l) => (
                <tr key={l.id} className="border-b last:border-0">
                  <td className="py-2 pr-4 text-muted-foreground">{l.position}</td>
                  <td className="py-2 pr-4">
                    <Link href={`/products/${l.variant.product.id}`} className="link">
                      <span className="font-mono">{l.variant.product.sku}</span> -{' '}
                      {localName(l.variant.product, locale)}
                    </Link>
                    <span className="text-muted-foreground">
                      {' '}
                      · {formatAttributes(l.variant.attributes, locale)}
                    </span>
                  </td>
                  <td className="py-2 pr-4 whitespace-nowrap">
                    <Link
                      href={cellHref(receipt.warehouse.code, l.cell.code)}
                      className="font-mono link"
                    >
                      {l.cell.code}
                    </Link>
                  </td>
                  <td className="py-2 pr-4 whitespace-nowrap">
                    <span className="font-mono text-xs">{l.lotNumber}</span>
                    <span className="text-xs text-muted-foreground">
                      {' '}
                      · {format.dateTime(l.expiresAt, { dateStyle: 'medium', timeZone: 'UTC' })}
                    </span>
                  </td>
                  <td className="py-2 pr-4 text-right whitespace-nowrap">
                    {format.number(l.qty)} {tu(l.variant.product.uom)}
                  </td>
                  <td className="py-2 pr-4 text-right whitespace-nowrap">{price(l.unitPrice)}</td>
                  <td className="py-2 text-right whitespace-nowrap">
                    {money(lineTotalCents(l.qty, l.unitPrice))}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t font-medium">
                <td colSpan={6} className="py-2 pr-4 text-right">
                  {t('linesTotal')}
                </td>
                <td className="py-2 text-right whitespace-nowrap tabular-nums">
                  {money(sumLinesCents(receipt.lines))}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      {receipt.status === 'POSTED' && (
        <section className="panel space-y-3 print:hidden" aria-labelledby="payments-title">
          <div className="flex flex-wrap items-center gap-3">
            <h2 id="payments-title" className="flex items-center gap-1.5 text-lg font-semibold">
              {tp('title')}
              <InfoTip>{tt('payments')}</InfoTip>
            </h2>
            <PaymentStatusBadge status={paymentStatus(receipt.docTotal, paidCents)} />
            <p className="text-sm text-muted-foreground tabular-nums">
              {tp('summary', { paid: money(paidCents), owed: money(owedCents) })}
            </p>
          </div>
          {receipt.payments.length > 0 && (
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[36rem] text-sm">
                <tbody className="tabular-nums">
                  {receipt.payments.map((p) => {
                    const label = `${format.dateTime(p.date, { dateStyle: 'medium', timeZone: 'UTC' })} · ${money(toCents(p.amount))}`;
                    return (
                      <tr key={p.id} className="border-b last:border-0">
                        <td className="py-2 pr-4 whitespace-nowrap">
                          {format.dateTime(p.date, { dateStyle: 'medium', timeZone: 'UTC' })}
                        </td>
                        <td className="py-2 pr-4 text-right font-medium whitespace-nowrap">
                          {money(toCents(p.amount))}
                        </td>
                        <td className="py-2 pr-4 text-muted-foreground">{p.note}</td>
                        <td className="py-2 pr-4 whitespace-nowrap text-muted-foreground">
                          {byName(p.createdBy, p.actor)}
                        </td>
                        <td className="w-8 py-1 text-right">
                          {can(role, 'payments') && (
                            <DeletePaymentButton
                              receiptId={receipt.id}
                              paymentId={p.id}
                              label={label}
                            />
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {owedCents > 0n && can(role, 'payments') && (
            <PaymentForm
              receiptId={receipt.id}
              owed={centsToString(owedCents)}
              today={todayInKyiv()}
              currency={cur}
            />
          )}
        </section>
      )}

      <section className={receipt.movements.length ? 'panel space-y-3 print:hidden' : 'hidden'}>
        <h2 className="text-lg font-semibold">{t('movements')}</h2>
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[40rem] text-sm">
            <tbody className="tabular-nums">
              {receipt.movements.map((m) => (
                <tr key={m.id} className="border-b last:border-0">
                  <td className="py-2 pr-4 whitespace-nowrap">{when(m.createdAt)}</td>
                  <td className="py-2 pr-4">{tr(m.reason)}</td>
                  <td className="py-2 pr-4">
                    <span className="font-mono">{m.unit.variant.product.sku}</span> -{' '}
                    {localName(m.unit.variant.product, locale)}
                  </td>
                  <td className="py-2 pr-4 font-mono text-xs">{m.unit.lot.number}</td>
                  <td className="py-2 pr-4">
                    {m.unit.cell && (
                      <Link
                        href={cellHref(receipt.warehouse.code, m.unit.cell.code)}
                        className="font-mono link"
                      >
                        {m.unit.cell.code}
                      </Link>
                    )}
                  </td>
                  <td
                    className={cn(
                      'py-2 text-right font-medium whitespace-nowrap',
                      m.delta > 0 && 'text-emerald-700',
                    )}
                  >
                    {m.delta > 0 ? '+' : '−'}
                    {format.number(Math.abs(m.delta))} {tu(m.unit.variant.product.uom)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="hidden grid-cols-2 gap-12 pt-10 text-sm print:grid">
        {[t('signDelivered'), t('signReceived')].map((label) => (
          <div key={label} className="space-y-1">
            <div className="h-10 border-b border-black" />
            <p>{label}</p>
          </div>
        ))}
      </div>

      {receipt.status === 'POSTED' && (
        <div className="space-y-2 border-t pt-4 print:hidden">
          <p className="max-w-2xl text-sm text-muted-foreground">{t('readOnly')}</p>
          {can(role, 'cancelReceipt') && (
            <CancelReceiptButton id={receipt.id} number={receipt.number} />
          )}
        </div>
      )}
    </div>
  );
}
