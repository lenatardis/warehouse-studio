import { userCan } from '@/lib/auth';
import { localName } from '@/lib/localized';
import { Truck } from 'lucide-react';
import { EmptyState } from '@/components/EmptyState';
import Link from 'next/link';
import { RowChevron } from '@/components/RowChevron';
import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import { prisma } from '@/lib/prisma';
import { outstanding } from '@/lib/payables';
import { centsToNumber } from '@/lib/money';
import { SupplierForm } from '../SupplierForm';
import { Panel } from '@/components/Panel';
import { PageHelp } from '@/components/help/PageHelp';

export default async function SuppliersPage() {
  const [t, format, locale, suppliers, posted] = await Promise.all([
    getTranslations('Suppliers'),
    getFormatter(),
    getLocale(),
    prisma.supplier.findMany({
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        nameUk: true,
        contact: true,
        _count: { select: { receipts: true } },
        receipts: { orderBy: { date: 'desc' }, take: 1, select: { date: true } },
      },
    }),
    // Posted receipts with their payments, for what's still owed per supplier.
    prisma.receipt.findMany({
      where: { status: 'POSTED' },
      select: {
        supplierId: true,
        currency: true,
        docTotal: true,
        exchangeRate: true,
        payments: { select: { amount: true } },
      },
    }),
  ]);
  const owedBySupplier = (id: number) =>
    outstanding(posted.filter((r) => r.supplierId === id)).byCurrency;

  return (
    <div className="container space-y-8">
      <h1 className="text-2xl font-semibold">{t('title')}</h1>
      <PageHelp page="suppliers" />

      {(await userCan('suppliers')) && (
        <Panel title={t('addTitle')} id="add-supplier">
          <SupplierForm />
        </Panel>
      )}

      {suppliers.length === 0 ? (
        <EmptyState icon={Truck} title={t('empty')} text={t('emptyText')} />
      ) : (
        <div className="relative panel overflow-x-auto">
          <table className="w-full min-w-[32rem] text-sm">
            <thead className="text-left text-muted-foreground">
              <tr className="border-b">
                <th className="py-2 pr-4 font-normal">{t('name')}</th>
                <th className="py-2 pr-4 font-normal">{t('contact')}</th>
                <th className="py-2 pr-4 text-right font-normal">{t('receipts')}</th>
                <th className="py-2 pr-4 text-right font-normal">{t('owed')}</th>
                <th className="py-2 text-right font-normal">{t('lastReceipt')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {suppliers.map((s) => (
                <tr key={s.id} className="group row-link border-b last:border-0">
                  <td className="py-2 pr-4">
                    <Link href={`/suppliers/${s.id}`} className="row-target font-medium">
                      {localName(s, locale)}
                    </Link>
                  </td>
                  <td className="py-2 pr-4 text-muted-foreground">{s.contact ?? '-'}</td>
                  <td className="py-2 pr-4 text-right tabular-nums">{s._count.receipts}</td>
                  <td className="py-2 pr-4 text-right whitespace-nowrap tabular-nums">
                    {[...owedBySupplier(s.id)]
                      .map(([currency, cents]) =>
                        format.number(centsToNumber(cents), { style: 'currency', currency }),
                      )
                      .join(' + ') || '-'}
                  </td>
                  <td className="py-2 text-right whitespace-nowrap tabular-nums">
                    {s.receipts[0]
                      ? format.dateTime(s.receipts[0].date, {
                          dateStyle: 'medium',
                          timeZone: 'UTC',
                        })
                      : '-'}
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
