'use client';

import { useId, useState, useTransition } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useDebouncedCallback } from 'use-debounce';
import { MovementReason } from '@/generated/prisma/enums';
import { InfoTip } from '@/components/InfoTip';

const FIELD = 'h-9 rounded-md border bg-background px-2 text-sm';

export function MovementFilters({
  cells,
  warehouses,
}: {
  cells: string[];
  /** Given only when the sidebar shows all warehouses. */
  warehouses?: { code: string; name: string }[];
}) {
  const t = useTranslations('Movements');
  const tr = useTranslations('Reason');
  const tt = useTranslations('Tips');
  const qId = useId();
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [pending, startTransition] = useTransition();

  // The SKU box keeps its own text while typing; re-synced when the URL changes.
  const urlQ = sp.get('q') ?? '';
  const [q, setQ] = useState(urlQ);
  const [syncedQ, setSyncedQ] = useState(urlQ);
  if (urlQ !== syncedQ) {
    setSyncedQ(urlQ);
    setQ(urlQ);
  }

  const set = (key: string, value: string, clear?: string) => {
    const next = new URLSearchParams(sp.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    if (clear) next.delete(clear);
    next.delete('page');
    startTransition(() => router.replace(`${pathname}?${next.toString()}`, { scroll: false }));
  };
  const setQDebounced = useDebouncedCallback((v: string) => set('q', v.trim()), 300);
  const hasFilters = ['wh', 'q', 'cell', 'reason', 'from', 'to'].some((k) => sp.get(k));

  return (
    <div className="flex flex-wrap items-end gap-3" aria-busy={pending}>
      {warehouses && (
        <label className="grid gap-1 text-sm">
          <span className="text-muted-foreground">{t('filterWarehouse')}</span>
          <select
            className={FIELD}
            value={sp.get('wh') ?? ''}
            onChange={(e) => set('wh', e.target.value, 'cell')}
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
      <div className="grid gap-1 text-sm">
        <span className="flex items-center gap-1">
          <label htmlFor={qId} className="text-muted-foreground">
            {t('filterProduct')}
          </label>
          <InfoTip>{tt('lotSearch')}</InfoTip>
        </span>
        <input
          id={qId}
          className={`${FIELD} w-40`}
          value={q}
          placeholder={t('productPlaceholder')}
          onChange={(e) => {
            setQ(e.target.value);
            setQDebounced(e.target.value);
          }}
        />
      </div>
      <label className="grid gap-1 text-sm">
        <span className="text-muted-foreground">{t('filterCell')}</span>
        <select
          className={FIELD}
          value={sp.get('cell') ?? ''}
          onChange={(e) => set('cell', e.target.value)}
        >
          <option value="">{t('all')}</option>
          {cells.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1 text-sm">
        <span className="text-muted-foreground">{t('filterReason')}</span>
        <select
          className={FIELD}
          value={sp.get('reason') ?? ''}
          onChange={(e) => set('reason', e.target.value)}
        >
          <option value="">{t('all')}</option>
          {Object.values(MovementReason).map((r) => (
            <option key={r} value={r}>
              {tr(r)}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1 text-sm">
        <span className="text-muted-foreground">{t('from')}</span>
        <input
          type="date"
          className={FIELD}
          value={sp.get('from') ?? ''}
          onChange={(e) => set('from', e.target.value)}
        />
      </label>
      <label className="grid gap-1 text-sm">
        <span className="text-muted-foreground">{t('to')}</span>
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
