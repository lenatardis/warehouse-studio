import Link from 'next/link';
import { RowChevron } from '@/components/RowChevron';
import { localName } from '@/lib/localized';
import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import type { Currency, ReceiptStatus } from '@/generated/prisma/enums';
import { ReceiptStatusBadge } from '@/components/ReceiptStatusBadge';
import { PaymentStatusBadge } from '@/components/PaymentStatusBadge';
import { paymentStatus, sumPaidCents } from '@/lib/payables';
import { centsToNumber, toBaseCents, toCents, type DecimalLike } from '@/lib/money';

export type ReceiptRow = {
  id: number;
  number: string;
  date: Date;
  status: ReceiptStatus;
  currency: Currency;
  exchangeRate: DecimalLike;
  docTotal: DecimalLike;
  supplier: { id: number; name: string; nameUk: string | null };
  warehouse: { code: string };
  _count: { lines: number };
  payments: { amount: DecimalLike }[];
};

/** Prisma `select` matching ReceiptRow. */
export const receiptRowSelect = {
  id: true,
  number: true,
  date: true,
  status: true,
  currency: true,
  exchangeRate: true,
  docTotal: true,
  supplier: { select: { id: true, name: true, nameUk: true } },
  warehouse: { select: { code: true } },
  _count: { select: { lines: true } },
  payments: { select: { amount: true } },
} as const;

export async function ReceiptsTable({
  receipts,
  showSupplier = true,
}: {
  receipts: ReceiptRow[];
  showSupplier?: boolean;
}) {
  const [t, format, locale] = await Promise.all([
    getTranslations('Receipts'),
    getFormatter(),
    getLocale(),
  ]);
  const money = (cents: bigint, currency: string) =>
    format.number(centsToNumber(cents), { style: 'currency', currency });

  return (
    <div className="relative overflow-x-auto">
      <table className="w-full min-w-[50rem] text-sm">
        <thead className="text-left text-muted-foreground">
          <tr className="border-b">
            <th className="py-2 pr-4 font-normal">{t('colDate')}</th>
            <th className="py-2 pr-4 font-normal">{t('colNumber')}</th>
            {showSupplier && <th className="py-2 pr-4 font-normal">{t('colSupplier')}</th>}
            <th className="py-2 pr-4 font-normal">{t('colStatus')}</th>
            <th className="py-2 pr-4 font-normal">{t('colPayment')}</th>
            <th className="py-2 pr-4 text-right font-normal">{t('colLines')}</th>
            <th className="py-2 pr-4 text-right font-normal">{t('colTotal')}</th>
            <th className="py-2 text-right font-normal">{t('colTotalBase')}</th>
            <th />
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {receipts.map((r) => {
            const cents = toCents(r.docTotal);
            return (
              <tr key={r.id} className="group row-link border-b last:border-0">
                <td className="py-2 pr-4 whitespace-nowrap">
                  {format.dateTime(r.date, { dateStyle: 'medium', timeZone: 'UTC' })}
                </td>
                <td className="py-2 pr-4">
                  <Link href={`/receipts/${r.id}`} className="row-target font-mono font-medium">
                    {r.number}
                  </Link>
                </td>
                {showSupplier && (
                  <td className="py-2 pr-4">
                    <Link
                      href={`/suppliers/${r.supplier.id}`}
                      className="row-above transition-colors hover:text-primary"
                    >
                      {localName(r.supplier, locale)}
                    </Link>
                    <span className="ml-1.5 text-xs text-muted-foreground">
                      → {r.warehouse.code}
                    </span>
                  </td>
                )}
                <td className="py-2 pr-4">
                  <ReceiptStatusBadge status={r.status} />
                </td>
                <td className="py-2 pr-4">
                  {r.status === 'POSTED' ? (
                    <PaymentStatusBadge
                      status={paymentStatus(r.docTotal, sumPaidCents(r.payments))}
                    />
                  ) : (
                    <span className="text-muted-foreground">-</span>
                  )}
                </td>
                <td className="py-2 pr-4 text-right">{r._count.lines}</td>
                <td className="py-2 pr-4 text-right whitespace-nowrap">
                  {money(cents, r.currency)}
                </td>
                <td className="py-2 text-right whitespace-nowrap">
                  {format.number(centsToNumber(toBaseCents(cents, r.exchangeRate)), {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </td>
                <RowChevron />
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
