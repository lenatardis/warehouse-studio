import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { prisma } from '@/lib/prisma';
import { ReceiptsTable, receiptRowSelect } from '@/app/(app)/receipts/ReceiptsTable';
import { SupplierForm } from '../SupplierForm';

export default async function SupplierPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();

  const [t, supplier] = await Promise.all([
    getTranslations('Suppliers'),
    prisma.supplier.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        contact: true,
        notes: true,
        receipts: { orderBy: [{ date: 'desc' }, { id: 'desc' }], select: receiptRowSelect },
      },
    }),
  ]);
  if (!supplier) notFound();

  return (
    <div className="container space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">{supplier.name}</h1>
        <Link
          href="/suppliers"
          className="inline-flex h-9 items-center rounded-md border bg-background px-3 text-sm"
        >
          {t('back')}
        </Link>
      </div>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">{t('edit')}</h2>
        <SupplierForm supplier={supplier} />
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">{t('itsReceipts')}</h2>
        {supplier.receipts.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('noReceipts')}</p>
        ) : (
          <ReceiptsTable receipts={supplier.receipts} showSupplier={false} />
        )}
      </section>
    </div>
  );
}
