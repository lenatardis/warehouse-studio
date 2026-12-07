import { userCan } from '@/lib/auth';
import { localName } from '@/lib/localized';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import { outstanding } from '@/lib/payables';
import { centsToNumber } from '@/lib/money';
import { prisma } from '@/lib/prisma';
import { ReceiptsTable, receiptRowSelect } from '@/app/(app)/receipts/ReceiptsTable';
import { SupplierForm } from '../SupplierForm';
import { PageHelp } from '@/components/help/PageHelp';

export default async function SupplierPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();

  const [t, format, locale, supplier] = await Promise.all([
    getTranslations('Suppliers'),
    getFormatter(),
    getLocale(),
    prisma.supplier.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        nameUk: true,
        contact: true,
        notes: true,
        receipts: { orderBy: [{ date: 'desc' }, { id: 'desc' }], select: receiptRowSelect },
      },
    }),
  ]);
  if (!supplier) notFound();
  // The form is a client component: give it only its own fields, not the
  // receipts (their Decimal amounts can't be passed to the browser).
  const { receipts, ...details } = supplier;
  const owed = outstanding(receipts.filter((r) => r.status === 'POSTED'));
  const owedText = [...owed.byCurrency]
    .map(([currency, cents]) =>
      format.number(centsToNumber(cents), { style: 'currency', currency }),
    )
    .join(' + ');

  return (
    <div className="container space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold">{localName(details, locale)}</h1>
          <p className="text-sm text-muted-foreground tabular-nums">
            {owedText ? t('owedLine', { amount: owedText }) : t('nothingOwed')}
          </p>
        </div>
        <Link
          href="/suppliers"
          className="inline-flex h-9 items-center rounded-md border border-input bg-secondary px-3 text-sm text-secondary-foreground transition-colors hover:border-primary/40 hover:bg-hover hover:text-primary"
        >
          {t('back')}
        </Link>
      </div>
      <PageHelp page="suppliers" />

      <section className={(await userCan('suppliers')) ? 'panel space-y-3' : 'hidden'}>
        <h2 className="text-lg font-semibold">{t('edit')}</h2>
        <SupplierForm supplier={details} />
      </section>

      <section className="panel space-y-3">
        <h2 className="text-lg font-semibold">{t('itsReceipts')}</h2>
        {receipts.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('noReceipts')}</p>
        ) : (
          <ReceiptsTable receipts={receipts} showSupplier={false} />
        )}
      </section>
    </div>
  );
}
