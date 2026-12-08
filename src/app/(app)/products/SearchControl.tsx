'use client';

import { useOptimistic, useState, useTransition } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useDebouncedCallback } from 'use-debounce';
import { useTranslations } from 'next-intl';
import { InfoTip } from '@/components/InfoTip';

type Sort = 'createdAt' | 'sku' | 'name';
type Dir = 'asc' | 'desc';

const normalizeSort = (v: string | null): Sort =>
  v === 'sku' || v === 'name' || v === 'createdAt' ? v : 'createdAt';
const normalizeDir = (v: string | null): Dir => (v === 'asc' ? 'asc' : 'desc');

export function SearchControls() {
  const t = useTranslations('Search');
  const tr = useTranslations('Register');
  const tc = useTranslations('Common');
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();

  // The URL is the source of truth for sort/dir; useOptimistic shows the new
  // value immediately while the navigation is in flight.
  const urlQ = sp.get('q') ?? '';
  const [isPending, startTransition] = useTransition();
  const [{ sort, dir }, setOptimistic] = useOptimistic({
    sort: normalizeSort(sp.get('sort')),
    dir: normalizeDir(sp.get('dir')),
  });

  // The search box keeps local state for typing, re-synced when the URL
  // changes from outside (back/forward): "adjust state during render".
  const [q, setQ] = useState(urlQ);
  const [syncedQ, setSyncedQ] = useState(urlQ);
  if (urlQ !== syncedQ) {
    setSyncedQ(urlQ);
    setQ(urlQ);
  }

  const replaceUrl = (next: { q: string; sort: Sort; dir: Dir }) => {
    const nextSp = new URLSearchParams(sp.toString());
    if (next.q) nextSp.set('q', next.q);
    else nextSp.delete('q');
    nextSp.set('sort', next.sort);
    nextSp.set('dir', next.dir);
    // changing q/sort/dir always goes back to page 1
    nextSp.set('page', '1');
    startTransition(() => {
      setOptimistic({ sort: next.sort, dir: next.dir });
      router.replace(`${pathname}?${nextSp.toString()}`, { scroll: false });
    });
  };

  const applyQ = useDebouncedCallback((nextQ: string) => {
    replaceUrl({ q: nextQ, sort, dir });
  }, 300);

  const onSortChange = (v: string) => replaceUrl({ q, sort: normalizeSort(v), dir });
  const onDirChange = (v: string) => replaceUrl({ q, sort, dir: normalizeDir(v) });

  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="grid gap-1">
        <label htmlFor="q" className="text-sm text-muted-foreground">
          {t('label')}
        </label>
        <input
          id="q"
          placeholder={t('placeholder')}
          value={q}
          onChange={(e) => {
            const v = e.target.value;
            setQ(v);
            applyQ(v);
          }}
          className="h-9 rounded-md border bg-background px-3"
        />
      </div>

      <div className="grid gap-1">
        <label htmlFor="sort" className="text-sm text-muted-foreground">
          {t('sortBy')}
        </label>
        <select
          id="sort"
          value={sort}
          onChange={(e) => onSortChange(e.target.value)}
          className="h-9 rounded-md border bg-background px-2"
        >
          <option value="createdAt">{t('sortCreated')}</option>
          <option value="sku">{tc('sku')}</option>
          <option value="name">{tc('name')}</option>
        </select>
      </div>

      <div className="grid gap-1">
        <label htmlFor="dir" className="text-sm text-muted-foreground">
          {t('direction')}
        </label>
        <select
          id="dir"
          value={dir}
          onChange={(e) => onDirChange(e.target.value)}
          className="h-9 rounded-md border bg-background px-2"
        >
          <option value="desc">{t('desc')}</option>
          <option value="asc">{t('asc')}</option>
        </select>
      </div>

      <div className="grid gap-1">
        <span className="flex h-5 items-center gap-1">
          <label htmlFor="reg" className="text-sm text-muted-foreground">
            {tr('listFilter')}
          </label>
          <InfoTip>{tr('listFilterTip')}</InfoTip>
        </span>
        <select
          id="reg"
          value={sp.get('reg') ?? ''}
          onChange={(e) => {
            const next = new URLSearchParams(sp.toString());
            if (e.target.value) next.set('reg', e.target.value);
            else next.delete('reg');
            next.set('page', '1');
            startTransition(() =>
              router.replace(`${pathname}?${next.toString()}`, { scroll: false }),
            );
          }}
          className="h-9 rounded-md border bg-background px-2"
        >
          <option value="">{tr('listAll')}</option>
          <option value="issues">{tr('listIssues')}</option>
          <option value="unlinked">{tr('listUnlinked')}</option>
        </select>
      </div>

      {isPending && <span className="text-sm text-muted-foreground">{t('updating')}</span>}
    </div>
  );
}
