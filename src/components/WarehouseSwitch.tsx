'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Building2 } from 'lucide-react';
import { setWarehouse } from '@/lib/warehouse-actions';

/** Which warehouse the pages show; "all" adds them up. Stored per browser. */
export function WarehouseSwitch({
  warehouses,
  current,
}: {
  warehouses: { code: string; name: string }[];
  /** The selected warehouse's code, or "ALL". */
  current: string;
}) {
  const t = useTranslations('Warehouses');
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <label className="block space-y-1.5">
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Building2 aria-hidden className="size-3.5" />
        {t('switch')}
      </span>
      <select
        value={current}
        disabled={pending}
        aria-busy={pending}
        onChange={(e) => {
          const code = e.target.value;
          startTransition(async () => {
            await setWarehouse(code);
            router.refresh();
          });
        }}
        className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground"
      >
        {warehouses.map((w) => (
          <option key={w.code} value={w.code}>
            {w.name}
          </option>
        ))}
        <option value="ALL">{t('all')}</option>
      </select>
    </label>
  );
}
