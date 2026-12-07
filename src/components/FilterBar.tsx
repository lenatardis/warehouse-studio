'use client';

import { useId, useState, useTransition } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useDebouncedCallback } from 'use-debounce';
import { Search } from 'lucide-react';
import { InfoTip } from '@/components/InfoTip';

export type FilterField =
  | { kind: 'search'; param: string; label: string; placeholder?: string; tip?: string }
  | {
      kind: 'select';
      param: string;
      label: string;
      options: { value: string; label: string }[];
      /** The "no filter" option's label; omit when the select always has a value. */
      allLabel?: string;
      /** Default value when the param is missing (for selects without an "all" option). */
      fallback?: string;
      /** Params to clear when this one changes (e.g. a cell when the warehouse changes). */
      clears?: string[];
    }
  | { kind: 'date'; param: string; label: string };

const FIELD = 'h-9 rounded-md border bg-background px-2 text-sm';

/**
 * A row of filters kept in the URL (so they survive reloads and can be
 * shared): a debounced search box, selects and dates, plus "Reset". Any
 * change goes back to page 1. The page reads the same params on the server.
 */
export function FilterBar({ fields }: { fields: FilterField[] }) {
  const t = useTranslations('Filters');
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const uid = useId();
  const [pending, startTransition] = useTransition();

  const set = (key: string, value: string, clears: string[] = []) => {
    const next = new URLSearchParams(sp.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    for (const c of clears) next.delete(c);
    next.delete('page');
    const qs = next.toString();
    startTransition(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
  };

  const params = fields.map((f) => f.param);
  const hasFilters = params.some((p) => sp.get(p));

  return (
    <div className="flex flex-wrap items-end gap-3" aria-busy={pending}>
      {fields.map((f) => {
        const id = `${uid}-${f.param}`;
        const label = (
          <span className="flex h-5 items-center gap-1">
            <label htmlFor={id} className="text-muted-foreground">
              {f.label}
            </label>
            {f.kind === 'search' && f.tip && <InfoTip>{f.tip}</InfoTip>}
          </span>
        );
        if (f.kind === 'search') {
          return (
            <div key={f.param} className="grid gap-1 text-sm">
              {label}
              <SearchBox
                id={id}
                value={sp.get(f.param) ?? ''}
                placeholder={f.placeholder}
                onChange={(v) => set(f.param, v)}
              />
            </div>
          );
        }
        if (f.kind === 'select') {
          return (
            <div key={f.param} className="grid gap-1 text-sm">
              {label}
              <select
                id={id}
                className={FIELD}
                value={sp.get(f.param) ?? f.fallback ?? ''}
                onChange={(e) => set(f.param, e.target.value, f.clears)}
              >
                {f.allLabel !== undefined && <option value="">{f.allLabel}</option>}
                {f.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
          );
        }
        return (
          <div key={f.param} className="grid gap-1 text-sm">
            {label}
            <input
              id={id}
              type="date"
              className={FIELD}
              value={sp.get(f.param) ?? ''}
              onChange={(e) => set(f.param, e.target.value)}
            />
          </div>
        );
      })}
      {hasFilters && (
        <button
          type="button"
          onClick={() => {
            const next = new URLSearchParams(sp.toString());
            for (const p of [...params, 'page']) next.delete(p);
            const qs = next.toString();
            startTransition(() =>
              router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }),
            );
          }}
          className="h-9 px-2 text-sm text-muted-foreground transition-colors hover:text-primary"
        >
          {t('reset')}
        </button>
      )}
    </div>
  );
}

/** Keeps its own text while typing; the URL is updated 300 ms after the last key. */
function SearchBox({
  id,
  value,
  placeholder,
  onChange,
}: {
  id: string;
  value: string;
  placeholder?: string;
  onChange: (v: string) => void;
}) {
  const [text, setText] = useState(value);
  const [synced, setSynced] = useState(value);
  // Back/forward or Reset changed the URL: show its value ("adjust state during render").
  if (value !== synced) {
    setSynced(value);
    setText(value);
  }
  const push = useDebouncedCallback((v: string) => onChange(v.trim()), 300);
  return (
    <div className="relative">
      <Search
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-2 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <input
        id={id}
        type="search"
        maxLength={60}
        className={`${FIELD} w-64 pl-8`}
        value={text}
        placeholder={placeholder}
        onChange={(e) => {
          setText(e.target.value);
          push(e.target.value);
        }}
      />
    </div>
  );
}
