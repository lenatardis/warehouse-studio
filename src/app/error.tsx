'use client';

import { useTranslations } from 'next-intl';

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations('ErrorPage');
  return (
    <div className="container space-y-4">
      <h1 className="text-xl font-semibold">{t('title')}</h1>
      <p className="text-sm text-muted-foreground">{error.message || t('unknown')}</p>
      <button
        onClick={reset}
        className="inline-flex h-9 items-center rounded-md border bg-background px-3"
      >
        {t('retry')}
      </button>
    </div>
  );
}
