'use client';

import { useTransition } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { ReceiptStatus } from '@/generated/prisma/enums';

const FIELD = 'h-9 rounded-md border bg-background px-2 text-sm';

export function ReceiptFilters({
  suppliers,
  warehouses,
}: {
  suppliers: { id: number; name: string }[];
  /** Given only when the sidebar shows all warehouses. */
  warehouses?: { code: string; name: string }[];
}) {
  const t = useTranslations('Receipts');
  const ts = useTranslations('Status');
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [pending, startTransition] = useTransition();

  const set = (key: string, value: string) => {
    const next = new URLSearchParams(sp.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete('page'); // a new filter starts from page 1
    startTransition(() => router.replace(`${pathname}?${next.toString()}`, { scroll: false }));
  };
  const hasFilters = ['wh', 'supplier', 'status', 'from', 'to'].some((k) => sp.get(k));

  return (
    <div className="flex flex-wrap items-end gap-3" aria-busy={pending}>
      {warehouses && (
        <label className="grid gap-1 text-sm">
          <span className="text-muted-foreground">{t('filterWarehouse')}</span>
          <select
            className={FIELD}
            value={sp.get('wh') ?? ''}
            onChange={(e) => set('wh', e.target.value)}
          >
            <option value="">{t('all')}</option>
            {warehouses.map((w) => (
              <option key={w.code} value={w.code}>
                {w.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="grid gap-1 text-sm">
        <span className="text-muted-foreground">{t('filterSupplier')}</span>
        <select
          className={FIELD}
          value={sp.get('supplier') ?? ''}
          onChange={(e) => set('supplier', e.target.value)}
        >
          <option value="">{t('all')}</option>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1 text-sm">
        <span className="text-muted-foreground">{t('filterStatus')}</span>
        <select
          className={FIELD}
          value={sp.get('status') ?? ''}
          onChange={(e) => set('status', e.target.value)}
        >
          <option value="">{t('all')}</option>
          {Object.values(ReceiptStatus).map((s) => (
            <option key={s} value={s}>
              {ts(s)}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1 text-sm">
        <span className="text-muted-foreground">{t('filterFrom')}</span>
        <input
          type="date"
          className={FIELD}
          value={sp.get('from') ?? ''}
          onChange={(e) => set('from', e.target.value)}
        />
      </label>
      <label className="grid gap-1 text-sm">
        <span className="text-muted-foreground">{t('filterTo')}</span>
        <input
          type="date"
          className={FIELD}
          value={sp.get('to') ?? ''}
          onChange={(e) => set('to', e.target.value)}
        />
      </label>
      {hasFilters && (
        <button
          type="button"
          onClick={() => startTransition(() => router.replace(pathname, { scroll: false }))}
          className="h-9 px-2 text-sm text-muted-foreground transition-colors hover:text-primary"
        >
          {t('reset')}
        </button>
      )}
    </div>
  );
}
