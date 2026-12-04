'use client';

import { useState, useTransition } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useDebouncedCallback } from 'use-debounce';
import { useTranslations } from 'next-intl';
import { Search, X } from 'lucide-react';
import { CELL_FILTERS, type CellFilter } from '@/lib/cell-search';
import { cn } from '@/lib/utils';

const FIELD = 'h-9 rounded-md border border-input bg-background px-2 text-sm';

/**
 * Cell code, aisle and status filters for the map. They live in the URL
 * (?q=&aisle=&f=), so the server renders the matching cells and a search can
 * be shared or bookmarked.
 */
export function CellSearch({ aisles }: { aisles: string[] }) {
  const t = useTranslations('Cells');
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [pending, startTransition] = useTransition();

  const urlQ = sp.get('q') ?? '';
  const aisle = sp.get('aisle') ?? '';
  const filter = sp.get('f') ?? '';
  // Local state for typing, re-synced when the URL changes from outside.
  const [q, setQ] = useState(urlQ);
  const [syncedQ, setSyncedQ] = useState(urlQ);
  if (urlQ !== syncedQ) {
    setSyncedQ(urlQ);
    setQ(urlQ);
  }

  const go = (patch: Record<string, string>) => {
    const next = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    const s = next.toString();
    startTransition(() => router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false }));
  };
  const applyQ = useDebouncedCallback((value: string) => go({ q: value.trim() }), 250);
  const active = Boolean(urlQ || aisle || filter);

  return (
    <div className="flex flex-wrap items-end gap-3" aria-busy={pending}>
      <div className="grid gap-1">
        <label htmlFor="cell-q" className="text-sm text-muted-foreground">
          {t('findCode')}
        </label>
        <div className="relative">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <input
            id="cell-q"
            type="search"
            autoComplete="off"
            spellCheck={false}
            placeholder={t('findCodePlaceholder')}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              applyQ(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') applyQ.flush();
            }}
            className={cn(FIELD, 'w-64 pl-8 font-mono placeholder:font-sans')}
          />
        </div>
      </div>

      <div className="grid gap-1">
        <label htmlFor="cell-aisle" className="text-sm text-muted-foreground">
          {t('findAisle')}
        </label>
        <select
          id="cell-aisle"
          value={aisle}
          onChange={(e) => go({ aisle: e.target.value })}
          className={cn(FIELD, 'w-36')}
        >
          <option value="">{t('findAllAisles')}</option>
          {aisles.map((a) => (
            <option key={a} value={a}>
              {t('aisle', { aisle: a })}
            </option>
          ))}
        </select>
      </div>

      <div role="group" aria-label={t('findShow')} className="flex flex-wrap gap-1.5 pb-0.5">
        {CELL_FILTERS.map((f: CellFilter) => {
          const on = filter === f;
          return (
            <button
              key={f}
              type="button"
              aria-pressed={on}
              onClick={() => go({ f: on ? '' : f })}
              className={cn(
                'h-8 rounded-full border px-3 text-sm transition-colors',
                on
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-input bg-secondary text-secondary-foreground hover:border-primary/40 hover:bg-hover hover:text-primary',
              )}
            >
              {t(`findFilter.${f}`)}
            </button>
          );
        })}
      </div>

      {active && (
        <button
          type="button"
          onClick={() => {
            setQ('');
            go({ q: '', aisle: '', f: '' });
          }}
          className="ml-auto inline-flex h-8 items-center gap-1 rounded-md px-2 text-sm text-muted-foreground hover:bg-hover hover:text-foreground"
        >
          <X aria-hidden className="size-4" />
          {t('findClear')}
        </button>
      )}
    </div>
  );
}
