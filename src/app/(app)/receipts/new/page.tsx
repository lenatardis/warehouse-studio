import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { userCan } from '@/lib/auth';
import { loadEditorOptions, todayInKyiv } from '../data';
import { ReceiptEditor } from '../ReceiptEditor';
import { getScope } from '@/lib/warehouses';
import { prisma } from '@/lib/prisma';
import { PageHelp } from '@/components/help/PageHelp';

export default async function NewReceiptPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // From a cell page ("Add goods"): that cell on the first line, its warehouse on the receipt.
  const { cell: cellParam } = await searchParams;
  const cellId =
    typeof cellParam === 'string' && /^\d{1,9}$/.test(cellParam) ? Number(cellParam) : null;
  const fromCell = cellId
    ? await prisma.cell.findUnique({
        where: { id: cellId },
        select: { id: true, warehouseId: true },
      })
    : null;
  const [t, options, allowed, scope] = await Promise.all([
    getTranslations('Receipt'),
    getLocale().then(loadEditorOptions),
    userCan('receipts'),
    getScope(),
  ]);
  // Delivered to the warehouse being shown (the main one when showing all).
  const warehouseId = String(
    fromCell?.warehouseId ?? (scope.current ?? scope.warehouses[0])?.id ?? '',
  );
  return (
    <div className="container space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">{t('titleNew')}</h1>
        <Link
          href="/receipts"
          className="inline-flex h-9 items-center rounded-md border border-input bg-secondary px-3 text-sm text-secondary-foreground transition-colors hover:border-primary/40 hover:bg-hover hover:text-primary"
        >
          {t('back')}
        </Link>
      </div>
      <PageHelp page="receipt" />
      {!allowed ? (
        <p className="text-sm text-muted-foreground">{t('notAllowed')}</p>
      ) : (
        <ReceiptEditor
          options={options}
          initial={{
            supplierId: '',
            warehouseId,
            number: '',
            date: todayInKyiv(),
            currency: 'UAH',
            exchangeRate: '1',
            docTotal: '',
            comment: '',
            lines: [
              {
                key: 'first',
                variantId: '',
                cellId: fromCell ? String(fromCell.id) : '',
                qty: '',
                unitPrice: '',
                lotNumber: '',
                expiresAt: '',
              },
            ],
          }}
        />
      )}
    </div>
  );
}
