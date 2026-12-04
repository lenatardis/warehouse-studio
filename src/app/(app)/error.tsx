'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';

/**
 * Errors thrown while rendering a page. The layout (and its navigation) stays,
 * so people can retry or go elsewhere. The raw error is never shown: in
 * production its message may contain internals. The digest matches the
 * server log entry.
 */
export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations('ErrorPage');
  return (
    <div role="alert" className="container max-w-xl space-y-3">
      <h1 className="text-2xl font-semibold">{t('title')}</h1>
      <p className="text-sm text-muted-foreground">{t('text')}</p>
      {error.digest && (
        <p className="text-xs text-muted-foreground">
          {t('reference')} <span className="font-mono">{error.digest}</span>
        </p>
      )}
      <div className="flex gap-2">
        <Button type="button" onClick={reset}>
          {t('retry')}
        </Button>
        <Link
          href="/"
          className="inline-flex h-9 items-center rounded-md border border-input bg-secondary px-3 text-sm text-secondary-foreground transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-primary"
        >
          {t('home')}
        </Link>
      </div>
    </div>
  );
}
