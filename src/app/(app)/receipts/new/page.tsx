import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { userCan } from '@/lib/auth';
import { loadEditorOptions, todayInKyiv } from '../data';
import { ReceiptEditor } from '../ReceiptEditor';
import { getScope } from '@/lib/warehouses';

export default async function NewReceiptPage() {
  const [t, options, allowed, scope] = await Promise.all([
    getTranslations('Receipt'),
    getLocale().then(loadEditorOptions),
    userCan('receipts'),
    getScope(),
  ]);
  // Delivered to the warehouse being shown (the main one when showing all).
  const warehouseId = String((scope.current ?? scope.warehouses[0])?.id ?? '');
  return (
    <div className="container space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">{t('titleNew')}</h1>
        <Link
          href="/receipts"
          className="inline-flex h-9 items-center rounded-md border border-input bg-secondary px-3 text-sm text-secondary-foreground transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-primary"
        >
          {t('back')}
        </Link>
      </div>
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
                cellId: '',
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
