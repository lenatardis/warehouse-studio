import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { userCan } from '@/lib/auth';
import { loadEditorOptions, todayInKyiv } from '../data';
import { ReceiptEditor } from '../ReceiptEditor';

export default async function NewReceiptPage() {
  const [t, options, allowed] = await Promise.all([
    getTranslations('Receipt'),
    loadEditorOptions(),
    userCan('receipts'),
  ]);
  return (
    <div className="container space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">{t('titleNew')}</h1>
        <Link
          href="/receipts"
          className="inline-flex h-9 items-center rounded-md border bg-background px-3 text-sm"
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
