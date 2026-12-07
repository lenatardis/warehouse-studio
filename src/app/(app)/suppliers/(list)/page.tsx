import { userCan } from '@/lib/auth';
import { localName } from '@/lib/localized';
import { SearchX, Truck } from 'lucide-react';
import { z } from 'zod';
import { FilterBar } from '@/components/FilterBar';
import { EmptyState } from '@/components/EmptyState';
import Link from 'next/link';
import { RowChevron } from '@/components/RowChevron';
import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import { prisma } from '@/lib/prisma';
import { outstanding } from '@/lib/payables';
import { centsToNumber } from '@/lib/money';
import { AddSupplierButton } from '../AddSupplierButton';
import { PageHelp } from '@/components/help/PageHelp';

const FiltersSchema = z.object({
  q: z.string().trim().max(60).optional().catch(undefined),
  debt: z.enum(['owed', 'clear']).optional().catch(undefined),
  sort: z.enum(['name', 'owed', 'last']).catch('name'),
});

export default async function SuppliersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const f = FiltersSchema.parse(await searchParams);
  const [t, tf, format, locale, rows, posted, total] = await Promise.all([
    getTranslations('Suppliers'),
    getTranslations('Filters'),
    getFormatter(),
    getLocale(),
    prisma.supplier.findMany({
      where: f.q
        ? {
            OR: [
              { name: { contains: f.q, mode: 'insensitive' } },
              { nameUk: { contains: f.q, mode: 'insensitive' } },
              { contact: { contains: f.q, mode: 'insensitive' } },
            ],
          }
        : {},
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
    prisma.supplier.count(),
  ]);
  const owedOf = (id: number) => outstanding(posted.filter((r) => r.supplierId === id));
  const owedBySupplier = (id: number) => owedOf(id).byCurrency;

  // Debt and sorting need the computed balance: done here (a handful of suppliers).
  const suppliers = rows
    .map((s) => ({ ...s, owedBase: owedOf(s.id).baseCents }))
    .filter((s) => !f.debt || (f.debt === 'owed' ? s.owedBase > 0n : s.owedBase === 0n))
    .sort((a, b) => {
      if (f.sort === 'owed')
        return a.owedBase === b.owedBase ? 0 : a.owedBase > b.owedBase ? -1 : 1;
      if (f.sort === 'last') {
        return (b.receipts[0]?.date.getTime() ?? 0) - (a.receipts[0]?.date.getTime() ?? 0);
      }
      return localName(a, locale).localeCompare(localName(b, locale), locale);
    });
  const filtered = Boolean(f.q || f.debt);

  return (
    <div className="container space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        {(await userCan('suppliers')) && <AddSupplierButton />}
      </div>
      <PageHelp page="suppliers" />

      {total > 0 && (
        <FilterBar
          fields={[
            {
              kind: 'search',
              param: 'q',
              label: tf('search'),
              placeholder: t('searchPlaceholder'),
            },
            {
              kind: 'select',
              param: 'debt',
              label: t('owed'),
              allLabel: tf('all'),
              options: [
                { value: 'owed', label: t('debtOwed') },
                { value: 'clear', label: t('debtClear') },
              ],
            },
            {
              kind: 'select',
              param: 'sort',
              label: tf('sort'),
              fallback: 'name',
              options: [
                { value: 'name', label: t('sortName') },
                { value: 'owed', label: t('sortOwed') },
                { value: 'last', label: t('sortLast') },
              ],
            },
          ]}
        />
      )}

      {suppliers.length === 0 ? (
        filtered ? (
          <EmptyState
            icon={SearchX}
            title={t('noMatch')}
            action={{ href: '/suppliers', label: tf('reset') }}
          />
        ) : (
          <EmptyState icon={Truck} title={t('empty')} text={t('emptyText')} />
        )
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
