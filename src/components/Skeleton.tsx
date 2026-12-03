import { getTranslations } from 'next-intl/server';
import { cn } from '@/lib/utils';

/** A grey placeholder block. Skeletons are hidden from assistive tech; the wrapper announces loading. */
export function Block({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded bg-muted', className)} />;
}

/** Page wrapper for loading.tsx files: a title bar, then the page's own shape. */
export async function PageSkeleton({ children }: { children: React.ReactNode }) {
  const t = await getTranslations('Common');
  return (
    <div className="container space-y-6" aria-busy="true" aria-live="polite">
      <span className="sr-only">{t('loading')}</span>
      <Block className="h-8 w-48" />
      <div aria-hidden className="space-y-6">
        {children}
      </div>
    </div>
  );
}

/** A filter row: a few labelled fields side by side. */
export function FiltersSkeleton({ fields = 4 }: { fields?: number }) {
  return (
    <div className="flex flex-wrap items-end gap-3">
      {Array.from({ length: fields }).map((_, i) => (
        <div key={i} className="grid gap-2">
          <Block className="h-4 w-14" />
          <Block className="h-9 w-36" />
        </div>
      ))}
    </div>
  );
}

/** Table rows. */
export function RowsSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div className="space-y-2">
      <Block className="h-6 w-full opacity-60" />
      {Array.from({ length: rows }).map((_, i) => (
        <Block key={i} className="h-9 w-full" />
      ))}
    </div>
  );
}
