import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { userCan } from '@/lib/auth';
import { getScope } from '@/lib/warehouses';
import { loadTransferOptions } from '../data';
import { TransferEditor } from '../TransferEditor';
import { PageHelp } from '@/components/help/PageHelp';

export default async function NewTransferPage() {
  const [t, options, allowed, scope] = await Promise.all([
    getTranslations('Transfers'),
    getLocale().then(loadTransferOptions),
    userCan('stock'),
    getScope(),
  ]);
  // From the warehouse being shown (the main one when showing all), to the next one.
  const from = scope.current ?? scope.warehouses[0];
  const to = scope.warehouses.find((w) => w.id !== from?.id);
  return (
    <div className="container space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">{t('titleNew')}</h1>
        <Link
          href="/transfers"
          className="inline-flex h-9 items-center rounded-md border border-input bg-secondary px-3 text-sm text-secondary-foreground transition-colors hover:border-primary/40 hover:bg-hover hover:text-primary"
        >
          {t('back')}
        </Link>
      </div>
      <PageHelp page="transfer" />
      {!allowed || !from || !to ? (
        <p className="text-sm text-muted-foreground">{t('notAllowed')}</p>
      ) : (
        <TransferEditor
          options={options}
          initial={{
            fromWarehouseId: String(from.id),
            toWarehouseId: String(to.id),
            comment: '',
            lines: [{ key: 'first', stock: '', qty: '' }],
          }}
        />
      )}
    </div>
  );
}
